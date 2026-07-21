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
import type { LocalGenerateMessage, OffscreenMessage } from '../core/messages'

// Cache the loaded engine per model so we only pay the (large) load once.
let engine: MLCEngine | null = null
let loadedModel: string | null = null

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
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
    const adapter = gpu ? await gpu.requestAdapter().catch(() => null) : null
    if (!adapter) {
      throw new Error(
        "This device can't run the in-browser (Browser) engine — no WebGPU GPU adapter is available. " +
          'Use Ollama or Cloud (both work now), or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
      )
    }
    const eng = await getEngine(msg.model, requestId)

    send({ requestId, type: 'LOCAL_STATUS', text: 'Writing your reply on-device…' })
    const stream = await eng.chat.completions.create({
      messages: [
        { role: 'system', content: msg.system },
        { role: 'user', content: msg.user },
      ],
      temperature: 0.6,
      max_tokens: 1024,
      stream: true,
    })

    let text = ''
    for await (const chunk of stream) {
      const piece = chunk.choices?.[0]?.delta?.content ?? ''
      if (piece) {
        text += piece
        send({ requestId, type: 'LOCAL_CHUNK', text: piece })
      }
    }

    text = text.trim()
    if (!text) throw new Error('The on-device model returned an empty reply.')
    send({ requestId, type: 'LOCAL_DONE', text })
  } catch (err) {
    send({
      requestId,
      type: 'LOCAL_ERROR',
      message: err instanceof Error ? err.message : String(err),
    })
  }
}

chrome.runtime.onMessage.addListener((msg: LocalGenerateMessage) => {
  if (msg?.type === 'LOCAL_GENERATE') void handleGenerate(msg)
})
