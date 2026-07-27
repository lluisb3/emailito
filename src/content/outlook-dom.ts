// Outlook-on-the-web (OWA) DOM adapter. Like gmail-dom, this is the brittle
// site-specific layer — OWA is an obfuscated React app, so selectors are
// best-effort with fallbacks and may need tuning against the live DOM.
//
// Known-stable-ish anchors used here:
//  - rendered message bodies have ids like `UniqueMessageBody_<n>`
//  - the compose/reply editor is a contenteditable with aria-label "Message body"
import type { ThreadMessage } from '../core/types'
import type { MailAdapter } from './adapter'
import { insertDraftInto } from './compose-insert'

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
  const el = firstMatch([
    '[id$="_SUBJECT"]',
    'div[role="main"] [role="heading"]',
    'div[aria-label="Reading Pane"] [role="heading"]',
    'span[role="heading"]',
  ])
  return el?.textContent?.trim() ?? ''
}

function getThread(): ThreadMessage[] {
  const messages: ThreadMessage[] = []
  for (const body of messageBodies()) {
    const text = body.innerText?.trim()
    if (!text) continue
    // Look for a sender in this message's HEADER, not its body: an HTML email can
    // embed <span title="boss@corp.com"> in its content to spoof the From line
    // (which also feeds the prompt). Skip any candidate inside the rendered body.
    const container = body.closest('[role="listitem"], article, div[aria-label]') ?? body.parentElement
    const candidates = container?.querySelectorAll<HTMLElement>('span[title*="@"], span[aria-label*="@"]') ?? []
    let senderEl: HTMLElement | null = null
    for (const el of candidates) {
      if (!body.contains(el)) {
        senderEl = el
        break
      }
    }
    const from = senderEl?.getAttribute('title') || senderEl?.textContent?.trim() || undefined
    messages.push({ from, text })
  }
  return messages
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
  insertDraftInto(box, text)
  return true
}

export const outlookAdapter: MailAdapter = {
  name: 'outlook',
  hasOpenThread,
  getSubject,
  getThread,
  // Outlook adapter can't load collapsed messages; visible ones only.
  getFullThread: async () => getThread(),
  // No auto-open on Outlook yet (OWA's obfuscated DOM makes the reply control
  // too brittle to click blindly); inserts only into an already-open box.
  insertIntoCompose: async (text) => (insertIntoCompose(text) ? 'inserted' : 'failed'),
  insertTarget: () => (findComposeBox() ? 'open-box' : 'none'),
}
