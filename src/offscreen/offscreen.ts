// On-device inference engine. Runs inside an offscreen document so it has a
// full DOM + WebGPU access. The email content arrives here from the background,
// is fed to a model running locally in this browser, and the reply is sent
// back. Nothing is written to disk (beyond the model weights the browser
// caches) and no email content ever touches the network.

// NOTE: web-llm is imported *dynamically* (inside getEngine), never at the top
// level. A static import would evaluate WebLLM's module code the moment this
// offscreen document loads, which probes WebGPU and logs "No available adapters"
// on GPU-less machines before we can guard against it. Type-only import is safe.
import type { AppConfig, MLCEngine } from '@mlc-ai/web-llm'
import type {
  LocalCheckResult,
  LocalDeleteResult,
  LocalGenerateMessage,
  LocalWarmupMessage,
  OffscreenMessage,
  ToOffscreenMessage,
} from '../core/messages'
import { ADAPTER_ERRORS, type WebGpuFailure } from '../core/webgpu'
import LOCAL_MODEL_IDS from '../core/local-models.json'

// Cache the loaded engine per model so we only pay the (large) load once.
let engine: MLCEngine | null = null
let loadedModel: string | null = null

type GpuAdapterInfoLike = { vendor?: string; architecture?: string; device?: string; description?: string }
type GpuAdapterLike = { features?: { has(f: string): boolean }; info?: GpuAdapterInfoLike }

/**
 * True when the error means the cached engine is permanently dead rather than
 * this one request having failed. The WebGPU device can be lost under us —
 * driver reset, VRAM pressure, sleep/wake, or Chrome's experimental Linux
 * Vulkan backend giving up — and tvmjs then tears its objects down. The
 * MLCEngine object survives that, so the cache below happily keeps handing it
 * out while every single call on it throws forever. The only cure is dropping
 * the reference and loading a fresh engine, so these have to be recognizable.
 */
function isEngineDead(err: unknown): boolean {
  const m = err instanceof Error ? err.message : String(err)
  return /already been disposed|device (is|was) lost|destroyed device|invalid device|device lost/i.test(m)
}

/**
 * Drop the cached engine so the next request rebuilds one. Best-effort on the
 * GPU buffers: unload() on an already-disposed engine throws the very error
 * that got us here, so both the sync and async paths are swallowed.
 */
function discardEngine(): void {
  const old = engine
  engine = null
  loadedModel = null
  if (!old) return
  try {
    void old.unload().catch(() => {})
  } catch {
    /* already disposed — nothing left to free */
  }
}

// The settings dropdown lists q4f16 models (smallest / fastest), but their
// shaders start with `enable f16;`, which needs the WebGPU `shader-f16`
// feature. Some browsers expose a GPU adapter *without* it (Chrome's
// experimental Linux/Vulkan support today) — there the f16 shaders fail to
// compile with a cryptic "Invalid ShaderModule … index_kernel" after the full
// model download. Every listed model ships a q4f32 sibling that needs no f16,
// so silently substitute it. Costs some extra VRAM/download; beats a dead end.
function resolveModelForAdapter(model: string, adapter: GpuAdapterLike): string {
  if (adapter.features?.has('shader-f16')) return model
  return model.replace('q4f16_1', 'q4f32_1')
}

/**
 * A dead WebGPU stack does not always reject — `requestAdapter()` can simply
 * never settle (seen on Linux behind chrome://flags once the Vulkan backend
 * wedges). `.catch()` cannot rescue a promise that never settles, so race it
 * against a deadline: a adapter this slow is unusable anyway, and hanging here
 * freezes the panel on "Starting on-device model…" with no error at all.
 */
const ADAPTER_TIMEOUT_MS = 10_000

type AdapterProbe = { ok: true; adapter: GpuAdapterLike } | { ok: false; reason: WebGpuFailure }

async function probeAdapter(): Promise<AdapterProbe> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<GpuAdapterLike | null> } }).gpu
  if (!gpu) return { ok: false, reason: 'no-webgpu' }

  const TIMED_OUT = Symbol('timeout')
  const raced = await Promise.race([
    gpu.requestAdapter().catch(() => null),
    new Promise<typeof TIMED_OUT>((r) => setTimeout(() => r(TIMED_OUT), ADAPTER_TIMEOUT_MS)),
  ])
  if (raced === TIMED_OUT) return { ok: false, reason: 'timeout' }
  return raced ? { ok: true, adapter: raced } : { ok: false, reason: 'no-adapter' }
}

// Only one on-device generation may run at a time: WebLLM shares one engine and
// interleaving two streams (or loading two engines at once) corrupts output or
// OOMs the GPU. `active` serializes requests; `activeRequestId` lets a newer
// request or an ABORT cancel the current stream.
let active: Promise<void> = Promise.resolve()
let activeRequestId: string | null = null
/**
 * How many generations / warm-ups are holding the engine right now. Unlike
 * `activeRequestId` — which keeps its value after a request ends, since it
 * records who the engine belongs to — this returns to 0, so it can answer "is
 * it safe to unload?" for the Remove button.
 */
let running = 0

/** Run `job` on the single-engine queue, keeping `running` honest even if it throws. */
function enqueue(job: () => Promise<void>) {
  active = active
    .then(async () => {
      running++
      try {
        await job()
      } finally {
        running--
      }
    })
    // Load-bearing: `active` is the queue itself, and a rejected promise makes
    // every later .then() skip its callback outright — one unexpected throw
    // would stop the offscreen document serving anything for the rest of its
    // life, leaving the panel stuck on "Starting on-device model…" forever.
    .catch(() => {})
}

function send(msg: OffscreenMessage) {
  chrome.runtime.sendMessage(msg)
}

/**
 * WebLLM's prebuiltAppConfig points model_lib at raw.githubusercontent.com —
 * remotely hosted executable wasm, which the Chrome Web Store's MV3 policy
 * forbids. The runtimes are downloaded at BUILD time into the package
 * (scripts/fetch-webllm-wasm.mjs → public/webllm-wasm/), and this rewrites
 * each model record to load its wasm from inside the extension. Model WEIGHTS
 * (data, not code) still stream from huggingface.co as before.
 */
function bundledAppConfig(prebuilt: AppConfig): AppConfig {
  const bundled = new Set(LOCAL_MODEL_IDS.flatMap((id) => [id, id.replace('q4f16_1', 'q4f32_1')]))
  return {
    ...prebuilt,
    model_list: prebuilt.model_list
      .filter((m) => bundled.has(m.model_id))
      .map((m) => ({
        ...m,
        model_lib: chrome.runtime.getURL(`webllm-wasm/${new URL(m.model_lib).pathname.split('/').pop()}`),
      })),
  }
}

/**
 * A short GPU name for the settings page ("nvidia ada"), when the browser is
 * willing to say. Chrome masks these on some platforms and leaves the fields
 * empty strings, so this returns undefined rather than an empty label.
 */
function describeAdapter(adapter: GpuAdapterLike): string | undefined {
  const info = adapter.info
  if (!info) return undefined
  const label = info.description?.trim() || [info.vendor, info.architecture].filter(Boolean).join(' ').trim()
  return label || undefined
}

/**
 * The settings page's "Test browser engine" — the WebGPU counterpart of the
 * Ollama connection test. Like that one it checks the two things that actually
 * decide whether a draft will work (is the engine reachable, is the model
 * present) and deliberately does NOT generate: warming a cold model means a
 * multi-gigabyte download, which is not what a test button should trigger.
 *
 * Runs here rather than in the options page because this document is where the
 * model really runs — same adapter, same cache, same bundled model config — so
 * a pass here is evidence about the real path, not about a lookalike one.
 */
async function checkEnvironment(model: string): Promise<LocalCheckResult> {
  const probe = await probeAdapter()
  if (!probe.ok) return { ok: false, reason: probe.reason }

  const resolvedModel = resolveModelForAdapter(model, probe.adapter)
  const result: LocalCheckResult = {
    ok: true,
    resolvedModel,
    f16: probe.adapter.features?.has('shader-f16') ?? false,
    adapter: describeAdapter(probe.adapter),
    cached: 'unknown',
  }

  const { prebuiltAppConfig, hasModelInCache } = await import('@mlc-ai/web-llm')
  const appConfig = bundledAppConfig(prebuiltAppConfig)
  result.vramMb = appConfig.model_list.find((m) => m.model_id === resolvedModel)?.vram_required_MB

  try {
    result.cached = await hasModelInCache(resolvedModel, appConfig)
  } catch {
    // Cache API unavailable or the record moved: leave 'unknown'. Reporting
    // "not downloaded" here would be a guess dressed up as an answer.
  }

  try {
    const { quota, usage } = await navigator.storage.estimate()
    if (typeof quota === 'number') result.storageFreeBytes = Math.max(0, quota - (usage ?? 0))
  } catch {
    /* no quota API: the size warning is simply omitted */
  }

  return result
}

/**
 * Which request ids should see engine-load progress, evaluated at send time
 * because the answer changes mid-load. Callers decide:
 *
 * - a generation reports to whichever request is CURRENTLY being served, not to
 *   its own id: if a newer request queued behind this load (Regenerate during a
 *   download), the background relay only forwards messages matching the newest
 *   id, so tagging with the stale id would leave that user watching a frozen
 *   progress bar;
 * - a settings warm-up reports to itself, and additionally to any generation
 *   waiting behind it — otherwise a draft started mid-download would sit on
 *   "Starting on-device model…" with no progress until the download finished.
 */
type ProgressTargets = () => string[]

/**
 * Delete a model's weights from this browser. Sweeps the Cache API by URL
 * prefix rather than calling WebLLM's `deleteModelAllInfoInCache`, for two
 * reasons: that helper reads the shard manifest with `fetchWithCache`, which
 * DOWNLOADS it from huggingface.co when it isn't cached (a delete button must
 * never open a network connection), and it only removes shards the manifest
 * lists — leaving a half-finished download stranded on disk, which is exactly
 * the case someone reclaiming space needs cleaned up.
 *
 * Both quantizations go: the user picked a model, not a build, and the f16/f32
 * choice is made for them by the adapter.
 */
async function deleteCachedModel(model: string): Promise<LocalDeleteResult> {
  const { prebuiltAppConfig, hasModelInCache } = await import('@mlc-ai/web-llm')
  const appConfig = bundledAppConfig(prebuiltAppConfig)
  const ids = [...new Set([model, model.replace('q4f16_1', 'q4f32_1')])]
  // Every artifact lives under `<repo>/resolve/main/…`, so match on the repo URL
  // plus a slash. The slash is the load-bearing part: WebLLM ships ids whose
  // repo URL extends another's as a plain string (the `-1k` context variants
  // share a repo today, but a future `…-MLC-v2` would not), and a bare
  // startsWith would quietly delete a different model's weights.
  const prefixes = ids
    .map((id) => appConfig.model_list.find((m) => m.model_id === id)?.model)
    .filter((url): url is string => typeof url === 'string')
    .map((url) => (url.endsWith('/') ? url : `${url}/`))
  if (!prefixes.length) return { ok: false, message: `Unknown model: ${model}` }

  let entriesRemoved = 0
  for (const name of await caches.keys()) {
    const cache = await caches.open(name)
    for (const req of await cache.keys()) {
      if (prefixes.some((p) => req.url.startsWith(p)) && (await cache.delete(req))) entriesRemoved++
    }
  }

  // Free the VRAM too if the weights we just deleted are the ones loaded — but
  // never out from under a draft that is streaming right now.
  let keptLoaded = false
  if (loadedModel && ids.includes(loadedModel)) {
    if (running === 0) discardEngine()
    else keptLoaded = true
  }

  // Verify by effect rather than by "no exception was thrown": ask the same
  // question the Test button asks, and report what it now answers.
  let verifiedGone = true
  for (const id of ids) {
    try {
      if (await hasModelInCache(id, appConfig)) verifiedGone = false
    } catch {
      /* unreadable cache — the caller is told only what was confirmed */
    }
  }
  return { ok: true, entriesRemoved, verifiedGone, keptLoaded }
}

async function getEngine(model: string, progressTo: ProgressTargets): Promise<MLCEngine> {
  if (engine && loadedModel === model) return engine

  const status = (text: string, progress?: number) => {
    for (const requestId of progressTo()) send({ requestId, type: 'LOCAL_STATUS', text, progress })
  }

  status('Loading on-device model (first run downloads it)…', 0)

  // Switching models: free the old engine's GPU buffers first. Without the
  // unload the old model's VRAM stays allocated in this long-lived document
  // and a larger replacement model OOMs on 8GB cards.
  if (engine) {
    const old = engine
    engine = null
    loadedModel = null
    await old.unload().catch(() => {})
  }

  // Dynamic import: only pull in the (large) WebLLM bundle once we know a GPU
  // adapter exists — see the note at the top of this file.
  const { CreateMLCEngine, prebuiltAppConfig } = await import('@mlc-ai/web-llm')
  engine = await CreateMLCEngine(model, {
    appConfig: bundledAppConfig(prebuiltAppConfig),
    initProgressCallback: (report) => {
      status(report.text, typeof report.progress === 'number' ? report.progress : undefined)
    },
  })
  loadedModel = model
  return engine
}

/**
 * One full attempt: load (or reuse) the engine and stream a reply from it.
 * `onChunk` fires for every token that reaches the panel; the caller only cares
 * that it fired at all, because once the user is watching a partial draft a
 * retry would append a second one to it rather than replace it.
 */
async function streamReply(msg: LocalGenerateMessage, model: string, onChunk: () => void): Promise<void> {
  const { requestId } = msg
  const eng = await getEngine(model, () => [activeRequestId ?? requestId])

  send({ requestId, type: 'LOCAL_STATUS', text: 'Writing your reply on-device…' })
  const stream = await eng.chat.completions.create({
    messages: [
      { role: 'system', content: msg.system },
      { role: 'user', content: msg.user },
    ],
    temperature: 0.6,
    max_tokens: 2048,
    // Models this small fall into restating the same clause ("the boat trip is
    // for two, and the spa session is for two"). A mild frequency penalty
    // breaks the loop; kept low because a 1B model pushed harder starts
    // reaching for worse words to avoid repeating good ones. The cloud and
    // Ollama engines don't need it — Ollama already applies repeat_penalty.
    frequency_penalty: 0.3,
    stream: true,
  })

  let text = ''
  let truncated = false
  for await (const chunk of stream) {
    // A newer request (or an abort) superseded this one — stop streaming and
    // let WebLLM's async iterator clean up rather than writing stale tokens.
    if (activeRequestId !== requestId) {
      await eng.interruptGenerate?.()
      return
    }
    const piece = chunk.choices?.[0]?.delta?.content ?? ''
    if (piece) {
      text += piece
      onChunk()
      send({ requestId, type: 'LOCAL_CHUNK', text: piece })
    }
    if (chunk.choices?.[0]?.finish_reason === 'length') truncated = true
  }

  text = text.trim()
  if (activeRequestId !== requestId) return
  if (!text) throw new Error('The on-device model returned an empty reply.')
  send({ requestId, type: 'LOCAL_DONE', text, truncated })
}

async function handleGenerate(msg: LocalGenerateMessage) {
  const { requestId } = msg
  try {
    // Probe for a usable GPU adapter *before* WebLLM does — otherwise WebLLM
    // throws a cryptic "No available adapters" and logs it to the extension's
    // Errors panel. Throwing here keeps it caught and gives an actionable message.
    const probe = await probeAdapter()
    if (!probe.ok) throw new Error(ADAPTER_ERRORS[probe.reason])

    const model = resolveModelForAdapter(msg.model, probe.adapter)
    if (model !== msg.model) {
      send({
        requestId,
        type: 'LOCAL_STATUS',
        text: 'This GPU adapter lacks f16 shader support — using the f32 build of the model instead.',
      })
    }

    let emitted = false
    const markEmitted = () => {
      emitted = true
    }
    try {
      await streamReply(msg, model, markEmitted)
    } catch (err) {
      // A lost WebGPU device leaves a cached engine that throws "Object has
      // already been disposed" on every future call — so without this the
      // failure is permanent until the extension is reloaded. Rebuild once.
      // Only before the first token: after that a retry would append a second
      // draft to the partial one the user is already watching.
      if (!isEngineDead(err) || emitted) throw err
      discardEngine()
      if (activeRequestId !== requestId) return
      send({ requestId, type: 'LOCAL_STATUS', text: 'The GPU dropped the model — reloading it…' })
      await streamReply(msg, model, markEmitted)
    }
  } catch (err) {
    // Never leave a dead engine in the cache, whichever attempt failed.
    if (isEngineDead(err)) discardEngine()
    if (activeRequestId !== requestId) return // superseded/aborted; swallow
    send({
      requestId,
      type: 'LOCAL_ERROR',
      message: isEngineDead(err)
        ? 'The GPU dropped the on-device model (the WebGPU device was lost). Press Generate again to reload it — if it keeps happening, use Ollama or Claude.'
        : err instanceof Error
          ? err.message
          : String(err),
    })
  }
}

/**
 * Settings "Download model now" — the browser's `ollama pull`. Loads the model
 * without generating, so the multi-gigabyte first-run download happens while
 * the user is in settings expecting to wait, rather than in the middle of their
 * first draft. Loading it also leaves the engine warm in VRAM, so the draft
 * after this one starts immediately.
 *
 * Deliberately does NOT claim `activeRequestId`: that field means "the request
 * the engine belongs to", and stealing it here would make a draft already
 * streaming in a mail tab abandon itself mid-sentence.
 */
async function handleWarmup(msg: LocalWarmupMessage) {
  const { requestId } = msg
  try {
    const probe = await probeAdapter()
    if (!probe.ok) throw new Error(ADAPTER_ERRORS[probe.reason])

    const model = resolveModelForAdapter(msg.model, probe.adapter)
    if (model !== msg.model) {
      send({
        requestId,
        type: 'LOCAL_STATUS',
        text: 'This GPU adapter lacks f16 shader support — downloading the f32 build of the model instead.',
      })
    }
    await getEngine(model, () =>
      activeRequestId && activeRequestId !== requestId ? [requestId, activeRequestId] : [requestId],
    )
    send({ requestId, type: 'LOCAL_READY', model })
  } catch (err) {
    if (isEngineDead(err)) discardEngine()
    send({ requestId, type: 'LOCAL_ERROR', message: err instanceof Error ? err.message : String(err) })
  }
}

chrome.runtime.onMessage.addListener((msg: ToOffscreenMessage, sender, sendResponse) => {
  // Only ever act on messages from our own extension's contexts.
  if (sender.id !== chrome.runtime.id) return
  if (msg?.type === 'LOCAL_CHECK') {
    // Not queued behind `active`: the probe touches no engine state, and making
    // the test button wait out a 4 GB download would defeat its purpose.
    void checkEnvironment(msg.model)
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, reason: 'unreachable' } satisfies LocalCheckResult))
    return true // async sendResponse: keep the channel open
  }
  if (msg?.type === 'LOCAL_WARMUP') {
    // Queued like a generation — one engine, one load at a time — but without
    // taking ownership of it (see handleWarmup).
    enqueue(() => handleWarmup(msg))
    return
  }
  if (msg?.type === 'LOCAL_DELETE') {
    void deleteCachedModel(msg.model)
      .then(sendResponse)
      .catch((err) =>
        sendResponse({ ok: false, message: err instanceof Error ? err.message : String(err) } satisfies LocalDeleteResult),
      )
    return true // async sendResponse: keep the channel open
  }
  if (msg?.type === 'LOCAL_GENERATE') {
    // Mark this as the request that owns the engine, superseding any older one,
    // and run it after the current generation drains (serialized — never two at
    // once on the shared MLCEngine).
    activeRequestId = msg.requestId
    enqueue(() => handleGenerate(msg))
  } else if (msg?.type === 'LOCAL_ABORT') {
    if (activeRequestId === msg.requestId) {
      activeRequestId = null
      void engine?.interruptGenerate?.()
    }
  }
})
