// Background service worker: the router.
//
//   content(Port) --GENERATE--> background --+--> cloud: fetch Anthropic (BYO key)
//                                            +--> local: offscreen doc (WebLLM)
//
// It NEVER persists email content. Content lives in a local variable for the
// duration of one request and is dropped when the Port closes. No logging of
// bodies, no storage, no analytics.

// InboxSDK's background half: one onMessage listener that injects pageWorld.js
// (bundled, at the extension root) into Gmail's MAIN world when the content
// script asks. No network, no data handling — see src/content/gmail-inboxsdk.ts.
import '@inboxsdk/core/background.js'

import { PORT_NAME, type ErrorCode, type GenerateMessage, type OffscreenMessage, type PortResponse } from './core/messages'
import { cleanupLegacyStorageOnUpdate, getSettings, migrateOllamaDefaultOnUpdate } from './core/settings'
import { buildSystemPrompt, buildUserPrompt, sanitizeDraft } from './core/prompt'
import { generateCloud } from './core/cloud'
import { generateOllama } from './core/ollama'

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html'

let creatingOffscreen: Promise<void> | null = null

async function ensureOffscreen(): Promise<void> {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
  })
  if (contexts && contexts.length > 0) return

  if (creatingOffscreen) {
    await creatingOffscreen
    return
  }
  creatingOffscreen = chrome.offscreen.createDocument({
    url: OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: 'Run the on-device language model (WebGPU/WebLLM) in an isolated document.',
  })
  try {
    await creatingOffscreen
  } finally {
    creatingOffscreen = null
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return

  // MV3 terminates an idle service worker after ~30s, and a pending fetch does
  // NOT reset that timer — so waiting for Ollama to load a large model (30s+)
  // used to get the worker killed mid-request, aborting the load and leaving
  // the panel stuck. Any extension API call resets the timer; ping one for as
  // long as this generation's port is open.
  const keepalive = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000)
  port.onDisconnect.addListener(() => clearInterval(keepalive))

  port.onMessage.addListener(async (msg: GenerateMessage) => {
    if (msg.type !== 'GENERATE') return

    const post = (r: PortResponse) => {
      try {
        port.postMessage(r)
      } catch {
        /* port already closed */
      }
    }

    try {
      const settings = await getSettings()
      const mode = msg.mode ?? settings.mode
      const task = msg.request.task
      const system = buildSystemPrompt({ task, userName: settings.userName, signature: settings.signature })
      const user = buildUserPrompt(msg.request)
      // sanitizeDraft is reply-specific placeholder surgery ([Your Name] etc.);
      // summaries may legitimately contain bracketed text, leave them alone.
      const finalize = (text: string) => (task === 'summary' ? text.trim() : sanitizeDraft(text, settings.userName))

      // Abort the in-flight request when the content script disconnects the port
      // (the Stop button, or the panel closing).
      const controller = new AbortController()
      port.onDisconnect.addListener(() => controller.abort())

      if (mode === 'cloud') {
        post({ type: 'STATUS', text: 'Contacting Claude…' })
        const { text, truncated } = await generateCloud(
          { apiKey: settings.anthropicKey, model: settings.cloudModel, system, user, signal: controller.signal },
          (d) => post({ type: 'CHUNK', text: d }),
        )
        post({ type: 'DONE', text: finalize(text), truncated })
        return
      }

      if (mode === 'ollama') {
        post({ type: 'STATUS', text: `Connecting to Ollama (${settings.ollamaModel})…` })
        const { text } = await generateOllama(
          { baseUrl: settings.ollamaUrl, model: settings.ollamaModel, system, user, signal: controller.signal },
          (d) => post({ type: 'CHUNK', text: d }),
          (s) => post({ type: 'STATUS', text: s }),
        )
        post({ type: 'DONE', text: finalize(text) })
        return
      }

      // Local (on-device) path via the offscreen document.
      post({ type: 'STATUS', text: 'Starting on-device model…' })
      await ensureOffscreen()

      // Unguessable + unique per request: a `req-${seq}` counter reset to 1 on
      // every service-worker restart, so a stale generation from before the
      // restart could collide with the new request's relay.
      const requestId = crypto.randomUUID()

      const relay = (m: OffscreenMessage, sender: chrome.runtime.MessageSender) => {
        if (sender.id !== chrome.runtime.id) return // only our own offscreen doc
        if (m.requestId !== requestId) return
        if (m.type === 'LOCAL_STATUS') post({ type: 'STATUS', text: m.text, progress: m.progress })
        else if (m.type === 'LOCAL_CHUNK') post({ type: 'CHUNK', text: m.text })
        else if (m.type === 'LOCAL_DONE') {
          post({ type: 'DONE', text: finalize(m.text), truncated: m.truncated })
          chrome.runtime.onMessage.removeListener(relay)
        } else if (m.type === 'LOCAL_ERROR') {
          post({ type: 'ERROR', message: m.message })
          chrome.runtime.onMessage.removeListener(relay)
        }
      }
      chrome.runtime.onMessage.addListener(relay)
      port.onDisconnect.addListener(() => {
        chrome.runtime.onMessage.removeListener(relay)
        // Stop / panel closed: tell the offscreen doc to cancel, so the GPU
        // isn't left generating a draft nobody will read.
        void chrome.runtime.sendMessage({ type: 'LOCAL_ABORT', requestId }).catch(() => {})
      })

      // Awaited so a missing receiver (crashed offscreen doc) surfaces as an
      // error instead of leaving the panel stuck on "Starting…" forever.
      try {
        await chrome.runtime.sendMessage({
          type: 'LOCAL_GENERATE',
          requestId,
          model: settings.localModel,
          system,
          user,
        })
      } catch {
        chrome.runtime.onMessage.removeListener(relay)
        post({
          type: 'ERROR',
          message: 'Could not reach the on-device engine. Reload the mail tab and try again.',
        })
      }
    } catch (err) {
      const code = (err as { code?: ErrorCode })?.code
      post({
        type: 'ERROR',
        message: err instanceof Error ? err.message : String(err),
        ...(code ? { code } : {}),
      })
    }
  })
})

// Open the options page on install so the user sees the privacy model up front;
// on update, preserve a pre-0.5 user's effective Ollama model and delete the
// per-contact tone memory that pre-0.5.2 builds persisted.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage()
  else if (details.reason === 'update') {
    void migrateOllamaDefaultOnUpdate(details.previousVersion)
    void cleanupLegacyStorageOnUpdate()
  }
})

// Content scripts can't open the options page directly; relay the request —
// but only from our own extension's contexts.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.id !== chrome.runtime.id) return
  if (msg?.type === 'OPEN_OPTIONS') chrome.runtime.openOptionsPage()
})
