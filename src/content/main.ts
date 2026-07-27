// Content script entry: runs on Gmail and Outlook web. Wires the panel UI to a
// site-specific mail adapter and to the background service worker. Holds no
// email content beyond the moment a request is in flight.

import { PORT_NAME, type GenerateMessage, type PortResponse } from '../core/messages'
import { getSettings, onSettingsChanged, saveSettings } from '../core/settings'
import type { MailAdapter } from './adapter'
import { createGmailAdapter } from './gmail-inboxsdk'
import { outlookAdapter } from './outlook-dom'
import type { Mode, ResolvedMode, Task, Tone } from '../core/types'
import { hasUsableWebGPU } from './capability'
import { Panel } from './panel'

// Pick the adapter for whichever mail site we're on.
const adapter: MailAdapter = location.hostname.includes('google') ? createGmailAdapter() : outlookAdapter

let currentPort: chrome.runtime.Port | null = null
let lastArgs: { task: Task; instruction: string; tone: Tone; mode: Mode } | null = null

const panel = new Panel({
  onGenerate: (args) => void generate(args.task, args.instruction, args.tone, args.mode),
  onStop: () => {
    currentPort?.disconnect()
    currentPort = null
    panel.setGenerating(false)
    panel.setStatus('Stopped — partial draft kept.')
  },
  onRegenerate: () => {
    if (lastArgs) void generate(lastArgs.task, lastArgs.instruction, lastArgs.tone, lastArgs.mode)
    else panel.setStatus('Nothing to regenerate yet — generate a draft first.', true)
  },
  onInsert: (text) => {
    if (!text.trim()) return
    void (async () => {
      const outcome = await adapter.insertIntoCompose(text)
      // The Insert button label already announced reply-all BEFORE the click
      // (setInsertTarget), so the confirmations can stay short.
      if (outcome === 'inserted') {
        panel.setStatus('Inserted into your reply ✓')
      } else if (outcome === 'opened-reply-all') {
        panel.setStatus('Opened Reply all and inserted ✓ — check the To/Cc line.')
      } else if (outcome === 'opened-reply') {
        panel.setStatus('Opened a reply and inserted ✓')
      } else {
        void navigator.clipboard.writeText(text)
        panel.setStatus('No open reply box — copied to clipboard instead. Click Reply, then Insert.')
      }
      // A reply box is open now (or state changed) — relabel the Insert button.
      panel.setInsertTarget(adapter.insertTarget())
    })()
  },
  // Keep the Insert button's label honest each time the panel comes up — the
  // reply box / reply-all situation can change while the panel was closed.
  onOpened: () => panel.setInsertTarget(adapter.insertTarget()),
  onCopy: (text) => {
    if (!text.trim()) return
    void navigator.clipboard.writeText(text)
    panel.setStatus('Copied to clipboard ✓')
  },
  onOpenSettings: () => chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }),
  onCloudSetupSubmit: (key) => {
    void (async () => {
      // Reuse the already-saved key when the field is left blank (it is never
      // pre-filled into the page — see panel.showCloudSetup).
      const saved = await getSettings()
      const effectiveKey = key || saved.anthropicKey
      if (!effectiveKey) {
        panel.setStatus('Enter your Anthropic key, or choose an on-device mode.', true)
        return
      }
      await saveSettings({ anthropicKey: effectiveKey, cloudDisclosureAccepted: true })
      panel.hideCloudSetup()
      panel.setStatus('Claude enabled. Generating…')
      if (lastArgs) void generate(lastArgs.task, lastArgs.instruction, lastArgs.tone, lastArgs.mode)
    })()
  },
  onCloudSetupCancel: () => {
    panel.hideCloudSetup()
    panel.setMode('ollama')
    panel.setStatus('Staying on-device. Pick Ollama or Browser, or add a key later in Settings.')
  },
  onOllamaRetry: () => {
    panel.hideOllamaSetup()
    if (lastArgs) void generate(lastArgs.task, lastArgs.instruction, lastArgs.tone, lastArgs.mode)
  },
})

// Initialise panel mode/tone from saved settings, and keep in sync. The tone is
// the user's default; they pick per-reply in the panel. emailito deliberately
// does NOT remember who you reply to or persist any per-contact state.
//
// Sync only when the STORED default actually changes: every saveSettings call
// fires onChanged (e.g. the panel's own cloud-key save), and unconditionally
// resetting would silently revert the user's in-panel mode/tone picks.
let storedDefaults: { mode: Mode; tone: Tone } | null = null
void getSettings().then((s) => {
  storedDefaults = { mode: s.mode, tone: s.tone }
  panel.setMode(s.mode)
  panel.setTone(s.tone)
})
onSettingsChanged((s) => {
  if (s.mode !== storedDefaults?.mode) panel.setMode(s.mode)
  if (s.tone !== storedDefaults?.tone) panel.setTone(s.tone)
  storedDefaults = { mode: s.mode, tone: s.tone }
})

// Monotonic token: each generate() call claims it, and any older call still
// parked on an await (the up-to-5s full-thread expand, the GPU probe) abandons
// itself when superseded. Without it a second click during those awaits — the
// button is only disabled once setGenerating runs — opens a second port and
// the two streams interleave into the same output box.
let generationSeq = 0

async function generate(task: Task, instruction: string, tone: Tone, mode: Mode) {
  if (!adapter.hasOpenThread()) {
    panel.setStatus('Open an email first, then I can draft a reply.', true)
    return
  }
  const seq = ++generationSeq

  lastArgs = { task, instruction, tone, mode }
  // Cancel any generation still in flight before starting a new one, so two
  // streams can't interleave into the same draft box (Regenerate mid-stream).
  // Done BEFORE any await so the button disables and the old stream dies
  // before this call yields to the event loop.
  if (currentPort) {
    currentPort.disconnect()
    currentPort = null
  }
  panel.setGenerating(true)
  panel.resetOutput()

  // Summaries want the whole conversation: load collapsed messages too (may
  // visibly expand the thread — Gmail's own control). Replies use what's shown.
  if (task === 'summary') panel.setStatus('Reading the full thread…')
  const thread = task === 'summary' ? await adapter.getFullThread() : adapter.getThread()
  if (seq !== generationSeq) return // superseded while reading the thread
  if (thread.length === 0) {
    panel.setGenerating(false)
    panel.setStatus('Could not read the email content on this page.', true)
    return
  }

  // Resolve `auto` here, where we can probe the GPU: on-device if the device can
  // run it, otherwise Cloud (the user chose this fallback, with disclosure).
  let resolved: ResolvedMode
  if (mode === 'auto') {
    const gpu = await hasUsableWebGPU()
    resolved = gpu ? 'local' : 'cloud'
    panel.setStatus(
      gpu
        ? 'Auto → on-device (your device supports it) · preparing…'
        : 'Auto → Claude cloud (no GPU on this device; email is sent to Anthropic, not stored) · preparing…',
    )
  } else {
    resolved = mode
    panel.setStatus('Preparing…')
  }

  // First-run cloud gate: if this resolves to Cloud but there's no key or the
  // user hasn't accepted the disclosure, show the setup instead of erroring.
  if (resolved === 'cloud') {
    const settings = await getSettings()
    if (seq !== generationSeq) return
    if (!settings.anthropicKey || !settings.cloudDisclosureAccepted) {
      panel.setGenerating(false)
      panel.showCloudSetup(!!settings.anthropicKey)
      return
    }
  }
  if (seq !== generationSeq) return // superseded during the GPU probe

  const port = chrome.runtime.connect({ name: PORT_NAME })
  currentPort = port

  // If the background goes away mid-generation (service worker killed, crash),
  // surface it instead of leaving the panel on "Loading…" forever. Our own
  // disconnect() calls don't fire this — only the other end vanishing does.
  port.onDisconnect.addListener(() => {
    if (currentPort !== port) return // we finished/stopped normally
    currentPort = null
    panel.setGenerating(false)
    panel.setStatus('Lost the connection while generating — hit Generate to try again.', true)
  })
  const msg: GenerateMessage = {
    type: 'GENERATE',
    mode: resolved,
    request: { task, subject: adapter.getSubject(), thread, instruction, tone },
  }

  port.onMessage.addListener((res: PortResponse) => {
    if (res.type === 'STATUS') {
      panel.setStatus(res.text)
      if (typeof res.progress === 'number') panel.setProgress(res.progress)
    } else if (res.type === 'CHUNK') {
      panel.setStatus(task === 'summary' ? 'Summarizing the thread…' : 'Writing your reply…')
      panel.appendChunk(res.text)
    } else if (res.type === 'DONE') {
      panel.setGenerating(false)
      panel.setStatus(
        res.truncated
          ? `${task === 'summary' ? 'Summary' : 'Draft'} ready, but it hit the length limit and may be cut off — shorten your request or finish it by hand.`
          : task === 'summary'
            ? 'Summary ready.'
            : 'Draft ready — review before sending.',
        res.truncated,
      )
      panel.showResult(res.text)
      // The draft (and its Insert button) just became visible — label the
      // button with what inserting will do (open Reply all, plain Reply, …).
      panel.setInsertTarget(adapter.insertTarget())
      currentPort = null
      port.disconnect()
    } else if (res.type === 'ERROR') {
      panel.setGenerating(false)
      currentPort = null
      port.disconnect()
      // A down / blocked Ollama server gets the guided setup card instead of a
      // raw error line; everything else (incl. the friendly out-of-memory and
      // model-not-installed messages) shows inline.
      if (res.code === 'ollama-unreachable' || res.code === 'ollama-forbidden') {
        panel.showOllamaSetup(
          res.code === 'ollama-forbidden'
            ? "Ollama is running but refused the extension. Restart it with OLLAMA_ORIGINS='chrome-extension://*' ollama serve."
            : "emailito couldn't reach Ollama on your machine.",
        )
      } else {
        panel.setStatus(res.message, true)
      }
    }
  })

  port.postMessage(msg)
}
