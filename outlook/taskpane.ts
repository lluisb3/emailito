// emailito Outlook task pane. Reuses the extension's core engines + prompt logic
// (buildSystemPrompt/buildUserPrompt/sanitizeDraft, generateCloud, generateOllama)
// and adds the Outlook-specific bits: reading the open message and inserting a
// reply via Office.js. The engines run directly here (fetch) — the task pane is a
// full web context, so there's no background service worker like the extension.

import type { Mode, ResolvedMode, Tone } from '../src/core/types'
import { buildSystemPrompt, buildUserPrompt, sanitizeDraft } from '../src/core/prompt'
import { generateCloud } from '../src/core/cloud'
import { generateOllama } from '../src/core/ollama'
import { getSettings, saveSettings } from './settings'

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T

let generating = false

Office.onReady(() => {
  hydrateSettings()
  wireUi()
  setStatus('Ready. Open an email, then Generate.')
})

function wireUi() {
  $('[data-el="generate"]').addEventListener('click', () => void generate())
  $('[data-el="insert"]').addEventListener('click', insertReply)
  $('[data-el="copy"]').addEventListener('click', () => {
    void navigator.clipboard.writeText(draftEl().value)
    setStatus('Copied to clipboard ✓')
  })
  $('[data-el="discard"]').addEventListener('click', () => {
    draftEl().value = ''
    setStatus('')
  })
  $('[data-el="saveSettings"]').addEventListener('click', () => {
    saveSettings({
      mode: ($('[data-el="mode"]') as HTMLSelectElement).value as Mode,
      anthropicKey: ($('[data-el="key"]') as HTMLInputElement).value.trim(),
      cloudModel: ($('[data-el="cloudModel"]') as HTMLSelectElement).value,
      ollamaModel: ($('[data-el="ollamaModel"]') as HTMLInputElement).value.trim() || 'llama3.2:3b',
      ollamaUrl: ($('[data-el="ollamaUrl"]') as HTMLInputElement).value.trim() || 'http://localhost:11434',
      userName: ($('[data-el="userName"]') as HTMLInputElement).value.trim(),
      tone: ($('[data-el="tone"]') as HTMLSelectElement).value as Tone,
    })
    setStatus('Settings saved ✓')
  })
}

function hydrateSettings() {
  const s = getSettings()
  ;($('[data-el="mode"]') as HTMLSelectElement).value = s.mode === 'local' || s.mode === 'auto' ? 'cloud' : s.mode
  ;($('[data-el="key"]') as HTMLInputElement).value = s.anthropicKey
  ;($('[data-el="cloudModel"]') as HTMLSelectElement).value = s.cloudModel
  ;($('[data-el="ollamaModel"]') as HTMLInputElement).value = s.ollamaModel
  ;($('[data-el="ollamaUrl"]') as HTMLInputElement).value = s.ollamaUrl
  ;($('[data-el="userName"]') as HTMLInputElement).value = s.userName
  ;($('[data-el="tone"]') as HTMLSelectElement).value = s.tone
}

/** Read the currently open message (subject, body, sender) via Office.js. */
function readMessage(): Promise<{ subject: string; body: string; from?: string }> {
  return new Promise((resolve, reject) => {
    const item = Office.context.mailbox.item
    if (!item) return reject(new Error('No email is open. Open a message first.'))
    item.body.getAsync(Office.CoercionType.Text, (res) => {
      if (res.status !== Office.AsyncResultStatus.Succeeded) {
        return reject(new Error(res.error?.message || 'Could not read the email body.'))
      }
      const fromAddr = item.from ?? item.sender
      resolve({
        subject: item.subject ?? '',
        body: (res.value ?? '').trim(),
        from: fromAddr?.displayName || fromAddr?.emailAddress,
      })
    })
  })
}

async function generate() {
  if (generating) return
  const settings = getSettings()
  // Outlook MVP supports the cloud + ollama engines (both plain fetch). Browser
  // (WebLLM) can be added later; `auto`/`local` fall back to cloud here.
  const mode: ResolvedMode = settings.mode === 'ollama' ? 'ollama' : 'cloud'

  let msg: { subject: string; body: string; from?: string }
  try {
    msg = await readMessage()
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), true)
    return
  }
  if (!msg.body) {
    setStatus('Could not read the email content.', true)
    return
  }

  setGenerating(true)
  draftEl().value = ''
  setStatus(mode === 'cloud' ? 'Contacting Claude…' : 'Writing on-device via Ollama…')

  const system = buildSystemPrompt({ userName: settings.userName, signature: settings.signature })
  const user = buildUserPrompt({
    task: 'reply',
    subject: msg.subject,
    thread: [{ from: msg.from, text: msg.body }],
    instruction: ($('[data-el="instruction"]') as HTMLTextAreaElement).value,
    tone: ($('[data-el="tone"]') as HTMLSelectElement).value as Tone,
  })

  const onDelta = (d: string) => {
    draftEl().value += d
    draftEl().scrollTop = draftEl().scrollHeight
  }

  try {
    let text: string
    if (mode === 'cloud') {
      text = (await generateCloud({ apiKey: settings.anthropicKey, model: settings.cloudModel, system, user }, onDelta)).text
    } else {
      text = (
        await generateOllama(
          { baseUrl: settings.ollamaUrl, model: settings.ollamaModel, system, user },
          onDelta,
          (s) => setStatus(s),
        )
      ).text
    }
    draftEl().value = sanitizeDraft(text, settings.userName, msg.subject)
    setStatus('Draft ready — review, then Insert into reply.')
  } catch (e) {
    setStatus(e instanceof Error ? e.message : String(e), true)
  } finally {
    setGenerating(false)
  }
}

/** Insert the draft into a reply by opening Outlook's reply form prefilled. */
function insertReply() {
  const text = draftEl().value.trim()
  if (!text) return
  const item = Office.context.mailbox.item
  if (!item) {
    setStatus('No email open to reply to.', true)
    return
  }
  const html = text
    .split('\n')
    .map((l) => (l ? escapeHtml(l) : '<br>'))
    .join('<br>')
  item.displayReplyForm(`<div>${html}</div>`)
  setStatus('Opened a reply with your draft ✓')
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function draftEl(): HTMLTextAreaElement {
  return $('[data-el="draft"]') as HTMLTextAreaElement
}

function setGenerating(on: boolean) {
  generating = on
  const btn = $('[data-el="generate"]') as HTMLButtonElement
  btn.disabled = on
  btn.textContent = on ? 'Generating…' : 'Generate reply'
}

function setStatus(text: string, isError = false) {
  const el = $('[data-el="status"]')
  el.textContent = text
  el.classList.toggle('err', isError)
}
