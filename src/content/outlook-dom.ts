// Outlook-on-the-web (OWA) DOM adapter. Like gmail-dom, this is the brittle
// site-specific layer — OWA is an obfuscated React app, so selectors are
// best-effort with fallbacks and may need tuning against the live DOM.
//
// Known-stable-ish anchors used here:
//  - rendered message bodies have ids like `UniqueMessageBody_<n>`
//  - the compose/reply editor is a contenteditable with aria-label "Message body"
import type { ThreadMessage } from '../core/types'
import type { MailAdapter } from './adapter'

function isVisible(el: Element): boolean {
  const he = el as HTMLElement
  return !!(he.offsetParent !== null || he.getClientRects().length)
}

function firstMatch(selectors: string[]): HTMLElement | null {
  for (const sel of selectors) {
    const el = document.querySelector<HTMLElement>(sel)
    if (el && isVisible(el)) return el
  }
  return null
}

/** Rendered message bodies currently on screen (reading pane). */
function messageBodies(): HTMLElement[] {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('div[id^="UniqueMessageBody"], div[id^="uniqueMessageBody"]'),
  ).filter(isVisible)
  if (nodes.length) return nodes
  // Fallback: a rendered mail document region inside the reading pane.
  const rp = firstMatch(['div[role="main"]', 'div[aria-label="Reading Pane"]'])
  const doc = rp?.querySelector<HTMLElement>('div[role="document"], div.allowTextSelection')
  return doc && isVisible(doc) ? [doc] : []
}

function hasOpenThread(): boolean {
  return messageBodies().length > 0
}

function getSubject(): string {
  // The subject lives in an element whose id ends in "_SUBJECT" (verified in the
  // live OWA DOM); fall back to the reading-pane heading.
  const el = firstMatch(['[id$="_SUBJECT"]', 'div[role="main"] [role="heading"]', 'span[role="heading"]'])
  return el?.textContent?.trim() ?? ''
}

function getThread(): ThreadMessage[] {
  const messages: ThreadMessage[] = []
  for (const body of messageBodies()) {
    const text = body.innerText?.trim()
    if (!text) continue
    // Look for a sender near this message (an email-looking element in its header).
    const container = body.closest('[role="listitem"], article, div[aria-label]') ?? body.parentElement
    const senderEl = container?.querySelector<HTMLElement>('span[title*="@"], span[aria-label*="@"]')
    const from = senderEl?.getAttribute('title') || senderEl?.textContent?.trim() || undefined
    messages.push({ from, text })
  }
  return messages
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Find the reply/compose editable region, if the user has one open. */
function findComposeBox(): HTMLElement | null {
  const boxes = Array.from(
    document.querySelectorAll<HTMLElement>(
      'div[aria-label="Message body"][contenteditable="true"], ' +
        'div[aria-label*="essage body" i][contenteditable="true"], ' +
        'div[role="textbox"][contenteditable="true"]',
    ),
  ).filter(isVisible)
  return boxes.length ? boxes[boxes.length - 1] : null
}

function insertIntoCompose(text: string): boolean {
  const box = findComposeBox()
  if (!box) return false
  const html = text
    .split('\n')
    .map((line) => (line ? escapeHtml(line) : '<br>'))
    .join('<br>')
  box.focus()
  box.innerHTML = `<div>${html}</div><br>${box.innerHTML}`
  box.dispatchEvent(new InputEvent('input', { bubbles: true }))
  return true
}

/** The contact being replied to — the sender of the most recent message. */
function getContact(): string | undefined {
  const thread = getThread()
  return thread.length ? thread[thread.length - 1].from : undefined
}

export const outlookAdapter: MailAdapter = {
  name: 'outlook',
  hasOpenThread,
  getSubject,
  getThread,
  getContact,
  insertIntoCompose,
}
