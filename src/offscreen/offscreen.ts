// On-device inference engine. Runs inside an offscreen document so it has a
// full DOM + WebGPU access. The email content arrives here from the background,
// is fed to a model running locally in this browser, and the reply is sent
// back. Nothing is written to disk (beyond the model weights the browser
// caches) and no email content ever touches the network.

// NOTE: web-llm is imported *dynamically* (inside getEngine), never at the top
// level. A static import would evaluate WebLLM's module code the moment this
// offscreen document loads, which probes WebGPU and logs "No available adapters"
// on GPU-less machines before we can guard against it. Type-only import is safe.
import type { MLCEngine } from '@mlc-ai/web-llm'
import type { LocalGenerateMessage, OffscreenMessage, ToOffscreenMessage } from '../core/messages'

// Cache the loaded engine per model so we only pay the (large) load once.
let engine: MLCEngine | null = null
let loadedModel: string | null = null

// The settings dropdown lists q4f16 models (smallest / fastest), but their
// shaders start with `enable f16;`, which needs the WebGPU `shader-f16`
// feature. Some browsers expose a GPU adapter *without* it (Chrome's
// experimental Linux/Vulkan support today) — there the f16 shaders fail to
// compile with a cryptic "Invalid ShaderModule … index_kernel" after the full
// model download. Every listed model ships a q4f32 sibling that needs no f16,
// so silently substitute it. Costs some extra VRAM/download; beats a dead end.
function resolveModelForAdapter(model: string, adapter: { features?: { has(f: string): boolean } }): string {
  if (adapter.features?.has('shader-f16')) return model
  return model.replace('q4f16_1', 'q4f32_1')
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

async function getEngine(model: string, requestId: string): Promise<MLCEngine> {
  if (engine && loadedModel === model) return engine

  send({ requestId, type: 'LOCAL_STATUS', text: 'Loading on-device model (first run downloads it)…', progress: 0 })

  // Dynamic import: only pull in the (large) WebLLM bundle once we know a GPU
  // adapter exists — see the note at the top of this file.
  const { CreateMLCEngine } = await import('@mlc-ai/web-llm')
  engine = await CreateMLCEngine(model, {
    initProgressCallback: (report) => {
      send({
        requestId,
        type: 'LOCAL_STATUS',
        text: report.text,
        progress: typeof report.progress === 'number' ? report.progress : undefined,
      })
    },
  })
  loadedModel = model
  return engine
}

async function handleGenerate(msg: LocalGenerateMessage) {
  const { requestId } = msg
  try {
    // Probe for a usable GPU adapter *before* WebLLM does — otherwise WebLLM
    // throws a cryptic "No available adapters" and logs it to the extension's
    // Errors panel. Throwing here keeps it caught and gives an actionable message.
    const gpu = (
      navigator as Navigator & {
        gpu?: { requestAdapter(): Promise<{ features?: { has(f: string): boolean } } | null> }
      }
    ).gpu
    const adapter = gpu ? await gpu.requestAdapter().catch(() => null) : null
    if (!adapter) {
      throw new Error(
        "This device can't run the in-browser (Browser) engine — no WebGPU GPU adapter is available. " +
          'Use Ollama or Cloud (both work now), or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
      )
    }
    const model = resolveModelForAdapter(msg.model, adapter)
    if (model !== msg.model) {
      send({
        requestId,
        type: 'LOCAL_STATUS',
        text: 'This GPU adapter lacks f16 shader support — using the f32 build of the model instead.',
      })
    }
    const eng = await getEngine(model, requestId)

    send({ requestId, type: 'LOCAL_STATUS', text: 'Writing your reply on-device…' })
    const stream = await eng.chat.completions.create({
      messages: [
        { role: 'system', content: msg.system },
        { role: 'user', content: msg.user },
      ],
      temperature: 0.6,
      max_tokens: 2048,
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
        send({ requestId, type: 'LOCAL_CHUNK', text: piece })
      }
      if (chunk.choices?.[0]?.finish_reason === 'length') truncated = true
    }

    text = text.trim()
    if (activeRequestId !== requestId) return
    if (!text) throw new Error('The on-device model returned an empty reply.')
    send({ requestId, type: 'LOCAL_DONE', text, truncated })
  } catch (err) {
    if (activeRequestId !== requestId) return // superseded/aborted; swallow
    send({
      requestId,
      type: 'LOCAL_ERROR',
      message: err instanceof Error ? err.message : String(err),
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
    activeRequestId = msg.requestId
    active = active.then(() => handleGenerate(msg))
  } else if (msg?.type === 'LOCAL_ABORT') {
    if (activeRequestId === msg.requestId) {
      activeRequestId = null
      void engine?.interruptGenerate?.()
    }
  }
})
