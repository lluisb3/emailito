// Everything that touches Gmail's DOM lives here. This is the brittle layer
// (Gmail can change its markup); isolating it makes it easy to swap for a
// hardened abstraction like InboxSDK later. No network, no storage — pure DOM.

import type { ThreadMessage } from '../core/types'
import type { MailAdapter } from './adapter'

function isVisible(el: Element): boolean {
  const he = el as HTMLElement
  return !!(he.offsetParent !== null || he.getClientRects().length)
}

/** Subject of the currently open conversation. */
export function getSubject(): string {
  const h = document.querySelector('h2.hP')
  return h?.textContent?.trim() ?? ''
}

/**
 * Extract the visible messages of the open thread, oldest first.
 * `.a3s` is Gmail's message-body container; `.gD` carries the sender.
 */
export function getThread(): ThreadMessage[] {
  const bodies = Array.from(document.querySelectorAll('div.a3s')).filter(isVisible)
  const messages: ThreadMessage[] = []

  for (const body of bodies) {
    const text = (body as HTMLElement).innerText?.trim()
    if (!text) continue

    // The sender (.gD) lives in the message container (.gs), a few levels up
    // from the body (.a3s). Use .gs directly — .ii is closer but doesn't hold it.
    const container = body.closest('.gs') ?? body.closest('.adn') ?? body.parentElement
    const senderEl = container?.querySelector('.gD') as HTMLElement | null
    const from =
      senderEl?.getAttribute('email') || senderEl?.getAttribute('name') || senderEl?.textContent?.trim() || undefined

    messages.push({ from, text })
  }
  return messages
}

/** True if there's an email thread on screen we can reply to. */
export function hasOpenThread(): boolean {
  return document.querySelector('div.a3s') !== null
}

/** Find the active reply/compose editable box, if the user has one open. */
export function findComposeBox(): HTMLElement | null {
  const boxes = Array.from(
    document.querySelectorAll<HTMLElement>('div[aria-label="Message Body"][contenteditable="true"], div.editable[contenteditable="true"]'),
  ).filter(isVisible)
  return boxes.length ? boxes[boxes.length - 1] : null
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/**
 * Insert text into the compose box (prepending above any quoted history),
 * dispatching an input event so Gmail registers the change.
 * Returns false if no compose box is open.
 */
export function insertIntoCompose(text: string): boolean {
  const box = findComposeBox()
  if (!box) return false

  const html = text
    .split('\n')
    .map((line) => (line ? escapeHtml(line) : '<br>'))
    .join('<br>')

  box.focus()
  // Put the draft at the top; keep whatever quoted content Gmail already placed.
  box.innerHTML = `<div>${html}</div><br>${box.innerHTML}`
  box.dispatchEvent(new InputEvent('input', { bubbles: true }))
  return true
}

/** The contact being replied to — the sender of the most recent message. */
function getContact(): string | undefined {
  const thread = getThread()
  return thread.length ? thread[thread.length - 1].from : undefined
}

export const gmailAdapter: MailAdapter = {
  name: 'gmail',
  hasOpenThread,
  getSubject,
  getThread,
  getContact,
  insertIntoCompose,
}
