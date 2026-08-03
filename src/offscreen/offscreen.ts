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
import type { LocalGenerateMessage, OffscreenMessage, ToOffscreenMessage } from '../core/messages'
import LOCAL_MODEL_IDS from '../core/local-models.json'

// Cache the loaded engine per model so we only pay the (large) load once.
let engine: MLCEngine | null = null
let loadedModel: string | null = null

type GpuAdapterLike = { features?: { has(f: string): boolean } }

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

type AdapterProbe =
  | { ok: true; adapter: GpuAdapterLike }
  | { ok: false; reason: 'no-webgpu' | 'no-adapter' | 'timeout' }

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

const ADAPTER_ERRORS: Record<'no-webgpu' | 'no-adapter' | 'timeout', string> = {
  'no-webgpu':
    "This browser doesn't expose WebGPU, so the in-browser (Browser) engine can't run. " +
    'Use Ollama or Claude, or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
  'no-adapter':
    "This device can't run the in-browser (Browser) engine — no WebGPU GPU adapter is available. " +
    'Use Ollama or Claude (both work now), or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
  timeout:
    "WebGPU stopped responding on this machine — the graphics driver never answered, so the in-browser engine can't start. " +
    'Restart Chrome and try again, or use Ollama or Claude in the meantime.',
}

// Only one on-device generation may run at a time: WebLLM shares one engine and
// interleaving two streams (or loading two engines at once) corrupts output or
// OOMs the GPU. `active` serializes requests; `activeRequestId` lets a newer
// request or an ABORT cancel the current stream.
let active: Promise<void> = Promise.resolve()
let activeRequestId: string | null = null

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

async function getEngine(model: string, requestId: string): Promise<MLCEngine> {
  if (engine && loadedModel === model) return engine

  // Engine-load progress is tagged with the id of the request CURRENTLY being
  // served (activeRequestId), not the closure's requestId: if a newer request
  // queued behind this load (Regenerate during a download), the background
  // relay only forwards messages matching the newest id — tagging with the
  // stale id would leave that user staring at a frozen progress bar.
  const progressTo = () => activeRequestId ?? requestId

  send({ requestId: progressTo(), type: 'LOCAL_STATUS', text: 'Loading on-device model (first run downloads it)…', progress: 0 })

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
      send({
        requestId: progressTo(),
        type: 'LOCAL_STATUS',
        text: report.text,
        progress: typeof report.progress === 'number' ? report.progress : undefined,
      })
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
  const eng = await getEngine(model, requestId)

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

chrome.runtime.onMessage.addListener((msg: ToOffscreenMessage, sender) => {
  // Only ever act on messages from our own extension's contexts.
  if (sender.id !== chrome.runtime.id) return
  if (msg?.type === 'LOCAL_GENERATE') {
    // Mark this as the request that owns the engine, superseding any older one,
    // and run it after the current generation drains (serialized — never two at
    // once on the shared MLCEngine).
    //
    // The trailing .catch is load-bearing: `active` is the queue itself, and a
    // rejected promise makes every later .then() skip its callback outright. One
    // unexpected throw would therefore stop handleGenerate from ever running
    // again for the life of this document — no status, no error, the panel just
    // sits on "Starting on-device model…" forever. Keep the chain resolved.
    activeRequestId = msg.requestId
    active = active.then(() => handleGenerate(msg)).catch(() => {})
  } else if (msg?.type === 'LOCAL_ABORT') {
    if (activeRequestId === msg.requestId) {
      activeRequestId = null
      void engine?.interruptGenerate?.()
    }
  }
})
