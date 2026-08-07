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

import {
  PORT_NAME,
  type ErrorCode,
  type GenerateMessage,
  type LocalCheckResult,
  type LocalDeleteResult,
  type OffscreenMessage,
  type PortResponse,
  type ToOffscreenMessage,
  type WarmupHandoff,
} from './core/messages'
import { cleanupLegacyStorageOnUpdate, getSettings, migrateOllamaDefaultOnUpdate } from './core/settings'
import { buildSystemPrompt, buildUserPrompt, sanitizeDraft } from './core/prompt'
import { detectLanguageName } from './core/language'
import { generateCloud } from './core/cloud'
import { generateOllama } from './core/ollama'

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html'

/**
 * How long the offscreen document gets to say anything at all after being
 * handed a generation, before we declare the on-device engine unreachable.
 * Generous: it only has to cover the WebGPU adapter probe (capped at 10s in
 * offscreen.ts) plus the first status message, never the model load itself.
 */
const FIRST_REPLY_TIMEOUT_MS = 30_000

/**
 * Ceiling for the settings page's browser-engine test. The probe inside the
 * offscreen document is itself capped (10s on the adapter) and everything after
 * it is local cache reads, so anything slower than this means the document
 * never really came up — which is an answer in itself, not a reason to hang.
 */
const CHECK_TIMEOUT_MS = 20_000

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

/**
 * Ask the offscreen document a question and wait for its answer, bringing it up
 * first exactly the way a real draft would. Returns `fallback` for every
 * failure — a dead document, a silent one, a rejected send — so the settings
 * page always has something true to render.
 */
async function askOffscreen<T>(msg: ToOffscreenMessage, fallback: T): Promise<T> {
  try {
    await ensureOffscreen()
    const TIMED_OUT = Symbol('timeout')
    const res = await Promise.race([
      chrome.runtime.sendMessage(msg),
      new Promise<typeof TIMED_OUT>((r) => setTimeout(() => r(TIMED_OUT), CHECK_TIMEOUT_MS)),
    ])
    if (res === TIMED_OUT || !res) return fallback
    return res as T
  } catch {
    return fallback
  }
}

/**
 * Settings "Download model now": hand the warm-up to the offscreen document and
 * report only whether it got there. Progress and completion reach the settings
 * page directly as LOCAL_STATUS / LOCAL_READY broadcasts carrying its own
 * requestId — the page outlives nothing here, so there is no relay to keep.
 */
async function startWarmup(requestId: string, model: string): Promise<WarmupHandoff> {
  try {
    await ensureOffscreen()
    await chrome.runtime.sendMessage({ type: 'LOCAL_WARMUP', requestId, model })
    return { ok: true }
  } catch {
    return { ok: false, message: 'Could not reach the browser engine. Reload the extension and try again.' }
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
      // Detected here, once, and handed to both prompt builders: naming the
      // language outright is the only formulation the small on-device models
      // actually obey (see src/core/language.ts). Costs no network and no
      // permission — it is Chrome's own detector.
      const language = await detectLanguageName(msg.request.thread.map((m) => m.text).join('\n\n'))
      const system = buildSystemPrompt({ task, userName: settings.userName, signature: settings.signature, language })
      const user = buildUserPrompt(msg.request, language)
      // sanitizeDraft is reply-specific placeholder surgery ([Your Name] etc.);
      // summaries may legitimately contain bracketed text, leave them alone.
      const finalize = (text: string) =>
        task === 'summary' ? text.trim() : sanitizeDraft(text, settings.userName, msg.request.subject)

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

      // sendMessage below resolves when the offscreen document *accepts* the
      // message, not when it starts working. If it then goes silent — a wedged
      // WebGPU probe, an engine that never loads — nothing in the relay ever
      // fires and the panel sits on "Starting on-device model…" with no error
      // and no way back. Give the first sign of life a deadline; every healthy
      // path emits a status inside a second, and the adapter probe itself is
      // capped well under this.
      let firstReplyTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
        firstReplyTimer = undefined
        chrome.runtime.onMessage.removeListener(relay)
        post({
          type: 'ERROR',
          message:
            'The on-device engine never responded. WebGPU is likely unavailable or stuck on this machine — ' +
            'restart Chrome and try again, or switch to Ollama or Claude.',
        })
      }, FIRST_REPLY_TIMEOUT_MS)
      const clearFirstReplyTimer = () => {
        if (firstReplyTimer) clearTimeout(firstReplyTimer)
        firstReplyTimer = undefined
      }

      const relay = (m: OffscreenMessage, sender: chrome.runtime.MessageSender) => {
        if (sender.id !== chrome.runtime.id) return // only our own offscreen doc
        if (m.requestId !== requestId) return
        clearFirstReplyTimer() // the engine is alive; it owns the timeline now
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
        clearFirstReplyTimer()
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
        clearFirstReplyTimer()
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

// The toolbar icon had no popup and no handler, so clicking it did nothing at
// all. Drafting is started from the launcher inside the mail tab, so the useful
// job for the icon is the one Chrome gives no other one-click route to: settings.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())

// Content scripts can't open the options page directly; relay the request —
// but only from our own extension's contexts.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return
  if (msg?.type === 'OPEN_OPTIONS') chrome.runtime.openOptionsPage()
  else if (msg?.type === 'CHECK_LOCAL') {
    const unreachable: LocalCheckResult = { ok: false, reason: 'unreachable' }
    void askOffscreen<LocalCheckResult>({ type: 'LOCAL_CHECK', model: msg.model }, unreachable).then(sendResponse)
    return true // async sendResponse: keep the channel open
  } else if (msg?.type === 'DELETE_LOCAL') {
    const unreachable: LocalDeleteResult = {
      ok: false,
      message: 'Could not reach the browser engine. Reload the extension and try again.',
    }
    void askOffscreen<LocalDeleteResult>({ type: 'LOCAL_DELETE', model: msg.model }, unreachable).then(sendResponse)
    return true // async sendResponse: keep the channel open
  } else if (msg?.type === 'WARMUP_LOCAL') {
    void startWarmup(msg.requestId, msg.model).then(sendResponse)
    return true // async sendResponse: keep the channel open
  }
})
