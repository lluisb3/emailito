// Content script entry: runs on Gmail and Outlook web. Wires the panel UI to a
// site-specific mail adapter and to the background service worker. Holds no
// email content beyond the moment a request is in flight.

import { PORT_NAME, type GenerateMessage, type PortResponse } from '../core/messages'
import { getSettings, onSettingsChanged, saveSettings } from '../core/settings'
import type { MailAdapter } from './adapter'
import { gmailAdapter } from './gmail-dom'
import { outlookAdapter } from './outlook-dom'
import type { Mode, ResolvedMode, Tone } from '../core/types'
import { getRememberedTone, rememberTone } from '../core/tone-memory'
import { hasUsableWebGPU } from './capability'
import { Panel } from './panel'

// Pick the adapter for whichever mail site we're on.
const adapter: MailAdapter = location.hostname.includes('google') ? gmailAdapter : outlookAdapter

let currentPort: chrome.runtime.Port | null = null
let lastArgs: { instruction: string; tone: Tone; mode: Mode } | null = null

const panel = new Panel({
  onGenerate: (args) => void generate(args.instruction, args.tone, args.mode),
  onStop: () => {
    currentPort?.disconnect()
    currentPort = null
    panel.setGenerating(false)
    panel.setStatus('Stopped — partial draft kept.')
  },
  onRegenerate: () => {
    if (lastArgs) void generate(lastArgs.instruction, lastArgs.tone, lastArgs.mode)
    else panel.setStatus('Nothing to regenerate yet — generate a draft first.', true)
  },
  onInsert: (text) => {
    if (!text.trim()) return
    if (adapter.insertIntoCompose(text)) {
      panel.setStatus('Inserted into your reply ✓')
    } else {
      void navigator.clipboard.writeText(text)
      panel.setStatus('No open reply box — copied to clipboard instead. Click Reply, then Insert.')
    }
  },
  onCopy: (text) => {
    if (!text.trim()) return
    void navigator.clipboard.writeText(text)
    panel.setStatus('Copied to clipboard ✓')
  },
  onOpenSettings: () => chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' }),
  onOpened: () => void applyToneForCurrentContact(),
  onCloudSetupSubmit: (key) => {
    if (!key) {
      panel.setStatus('Enter your Anthropic key, or choose an on-device mode.', true)
      return
    }
    void saveSettings({ anthropicKey: key, cloudDisclosureAccepted: true }).then(() => {
      panel.hideCloudSetup()
      panel.setStatus('Cloud enabled. Generating…')
      if (lastArgs) void generate(lastArgs.instruction, lastArgs.tone, lastArgs.mode)
    })
  },
  onCloudSetupCancel: () => {
    panel.hideCloudSetup()
    panel.setMode('ollama')
    panel.setStatus('Staying on-device. Pick Ollama or Browser, or add a key later in Settings.')
  },
  onOllamaRetry: () => {
    panel.hideOllamaSetup()
    if (lastArgs) void generate(lastArgs.instruction, lastArgs.tone, lastArgs.mode)
  },
})

// Set the tone dropdown for whoever we're replying to now: the saved tone if we
// have one, otherwise the default — so switching contacts always reflects THAT
// contact, not the last tone used with anyone.
async function applyToneForCurrentContact() {
  const settings = await getSettings()
  const remembered = await getRememberedTone(adapter.getContact())
  panel.setTone(remembered ?? settings.tone)
  if (remembered) panel.setStatus(`Using your saved tone for this contact: ${remembered}`)
}

// Re-apply when the user opens a different email (SPA URL change), even if the
// panel stayed open. Gmail changes the hash; Outlook changes the path.
let lastUrl = location.href
setInterval(() => {
  if (location.href === lastUrl) return
  lastUrl = location.href
  setTimeout(() => {
    if (adapter.hasOpenThread()) void applyToneForCurrentContact()
  }, 600)
}, 1000)

// Initialise panel mode/tone from saved settings, and keep in sync.
void getSettings().then((s) => {
  panel.setMode(s.mode)
  panel.setTone(s.tone)
})
onSettingsChanged((s) => {
  panel.setMode(s.mode)
  panel.setTone(s.tone)
})

async function generate(instruction: string, tone: Tone, mode: Mode) {
  if (!adapter.hasOpenThread()) {
    panel.setStatus('Open an email first, then I can draft a reply.', true)
    return
  }
  const thread = adapter.getThread()
  if (thread.length === 0) {
    panel.setStatus('Could not read the email content on this page.', true)
    return
  }

  lastArgs = { instruction, tone, mode }
  // Remember this tone for this contact so it's pre-selected next time.
  void rememberTone(adapter.getContact(), tone)
  panel.setGenerating(true)
  panel.resetOutput()

  // Resolve `auto` here, where we can probe the GPU: on-device if the device can
  // run it, otherwise Cloud (the user chose this fallback, with disclosure).
  let resolved: ResolvedMode
  if (mode === 'auto') {
    const gpu = await hasUsableWebGPU()
    resolved = gpu ? 'local' : 'cloud'
    panel.setStatus(
      gpu
        ? 'Auto → on-device (your device supports it) · preparing…'
        : 'Auto → Cloud (no GPU on this device; email is sent to Anthropic, not stored) · preparing…',
    )
  } else {
    resolved = mode
    panel.setStatus('Preparing…')
  }

  // First-run cloud gate: if this resolves to Cloud but there's no key or the
  // user hasn't accepted the disclosure, show the setup instead of erroring.
  if (resolved === 'cloud') {
    const settings = await getSettings()
    if (!settings.anthropicKey || !settings.cloudDisclosureAccepted) {
      panel.setGenerating(false)
      panel.showCloudSetup(settings.anthropicKey)
      return
    }
  }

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
    request: { subject: adapter.getSubject(), thread, instruction, tone },
  }

  port.onMessage.addListener((res: PortResponse) => {
    if (res.type === 'STATUS') {
      panel.setStatus(res.text)
      if (typeof res.progress === 'number') panel.setProgress(res.progress)
    } else if (res.type === 'CHUNK') {
      panel.setStatus('Writing your reply…')
      panel.appendChunk(res.text)
    } else if (res.type === 'DONE') {
      panel.setGenerating(false)
      panel.setStatus('Draft ready — review before sending.')
      panel.showResult(res.text)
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
            ? "Ollama is running but refused the extension. Restart it with OLLAMA_ORIGINS='*' ollama serve."
            : "emailito couldn't reach Ollama on your machine.",
        )
      } else {
        panel.setStatus(res.message, true)
      }
    }
  })

  port.onDisconnect.addListener(() => panel.setGenerating(false))
  port.postMessage(msg)
}
