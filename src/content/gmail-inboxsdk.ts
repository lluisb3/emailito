// Gmail adapter hardened with InboxSDK. The SDK (bundled locally — MV3, no
// remote code) tracks Gmail's markup changes upstream, replacing our
// reverse-engineered selectors as the primary read path. The old selector-based
// adapter (gmail-dom.ts) stays as the floor: it answers until the SDK loads,
// and again whenever the SDK has nothing to say (load failure, untracked view).
//
// Privacy: InboxSDK's usage telemetry and remote error reporting default ON —
// both are explicitly disabled at load below. With them off the SDK is pure
// local DOM code; email content flows nowhere it didn't already.

import * as InboxSDK from '@inboxsdk/core'
import type { ComposeView, ThreadView } from '@inboxsdk/core'
import type { ThreadMessage } from '../core/types'
import type { MailAdapter } from './adapter'
import { insertDraftInto } from './compose-insert'
import { findComposeBox, gmailAdapter as legacy } from './gmail-dom'

// Registered InboxSDK app id (free, identifies the extension to the SDK only —
// no account, no data association; telemetry is disabled below regardless).
// Not a secret: it ships in the bundle and carries no privileges.
const APP_ID = 'sdk_emailito_1e35e9d664'

let thread: ThreadView | null = null
let compose: ComposeView | null = null

function initInboxSdk(): void {
  InboxSDK.load(2, APP_ID, { eventTracking: false, globalErrorLogging: false }).then(
    (sdk) => {
      sdk.Conversations.registerThreadViewHandler((tv) => {
        thread = tv
        tv.on('destroy', () => {
          if (thread === tv) thread = null
        })
      })
      sdk.Compose.registerComposeViewHandler((cv) => {
        compose = cv
        cv.on('destroy', () => {
          if (compose === cv) compose = null
        })
      })
    },
    (err) => {
      // SDK never loaded (Gmail change broke it, or it was blocked). The legacy
      // selector adapter keeps answering, so this is degraded, not broken.
      console.warn('[emailito] InboxSDK failed to load, using fallback selectors:', err)
    },
  )
}

/** Thread messages via the SDK, oldest first; [] if no tracked thread. */
function sdkThread(): ThreadMessage[] {
  if (!thread || thread.destroyed) return []
  const messages: ThreadMessage[] = []
  for (const mv of thread.getMessageViewsAll()) {
    // Any loaded message has a readable body, even when Gmail shows it
    // collapsed (e.g. it was expanded once). Unloaded stubs have none.
    if (!mv.isLoaded()) continue
    const text = mv.getBodyElement().innerText?.trim()
    if (!text) continue
    const sender = mv.getSender()
    messages.push({ from: sender.emailAddress || sender.name || undefined, text })
  }
  return messages
}

/**
 * Load the complete thread, expanding collapsed/hidden messages first.
 *
 * InboxSDK exposes no programmatic expand, so this clicks Gmail's own
 * "Expand all" toggle and waits for the SDK to report every message loaded.
 * The toggle is the first `button.bHI` in the thread header (the ⇕/print/
 * open-in-new trio; aria-labels are localized and jsname ids rotate across
 * page loads, so position is the only stable language-independent handle).
 * Clicked only while something is collapsed (`.kQ` hidden stubs / `.kv`
 * collapsed messages), so the toggle can never collapse an already-expanded
 * thread. Visibly expands the thread for the user — Gmail's own affordance,
 * harmless.
 */
async function sdkFullThread(): Promise<ThreadMessage[]> {
  if (!thread || thread.destroyed) return []

  const collapsed = () => document.querySelector('.kQ, .kv') !== null
  if (collapsed()) {
    const expandAll = document.querySelectorAll<HTMLElement>('button.bHI')[0]
    // Fallback: the "N older messages" pill at least reveals the hidden stubs.
    if (expandAll) expandAll.click()
    else document.querySelector<HTMLElement>('span.adx')?.click()
  }

  // Exit as soon as every message BODY is readable: no hidden `.kQ` stubs and
  // every SDK message view loaded. Deliberately NOT `!collapsed()` — that also
  // matches `.kv` (collapsed-but-loaded messages, whose bodies sdkThread reads
  // fine), and Gmail sometimes keeps messages .kv-collapsed after the expand
  // click, which would stall every summarize on such threads for the full 5s.
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const tv = thread
    if (!tv || tv.destroyed) return []
    if (!document.querySelector('.kQ') && tv.getMessageViewsAll().every((mv) => mv.isLoaded())) break
    await new Promise((r) => setTimeout(r, 200))
  }
  // On timeout, summarize whatever managed to load.
  return sdkThread()
}

/**
 * The bottom-of-thread reply controls (`span.ams`). Text and aria-labels are
 * localized, so language-independent handles only: the obfuscated-but-
 * years-stable classes (`bkI` reply-all, `bkH` reply) first, position as the
 * floor — with three controls the order is Reply · Reply all · Forward, with
 * two it is Reply · Forward. Prefers Reply-all whenever the thread has one
 * (the user's chosen default; the panel says so out loud after inserting).
 */
function findReplyControl(): { el: HTMLElement; all: boolean } | null {
  const btns = Array.from(document.querySelectorAll<HTMLElement>('span.ams')).filter(
    (el) => el.offsetParent !== null || el.getClientRects().length,
  )
  if (!btns.length) return null
  const replyAll = btns.find((b) => b.classList.contains('bkI')) ?? (btns.length >= 3 ? btns[1] : null)
  if (replyAll) return { el: replyAll, all: true }
  return { el: btns.find((b) => b.classList.contains('bkH')) ?? btns[0], all: false }
}

/** After clicking a reply control, wait for the inline compose editor. */
async function waitForComposeBox(timeoutMs = 3000): Promise<HTMLElement | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (compose && !compose.destroyed) return compose.getBodyElement()
    const box = findComposeBox()
    if (box) return box
    await new Promise((r) => setTimeout(r, 150))
  }
  return null
}

/**
 * Hybrid Gmail adapter: InboxSDK first, legacy selectors as fallback. Each call
 * prefers the SDK's answer and falls back when it has none, so a partial SDK
 * failure degrades to exactly today's behavior instead of a hard break.
 */
export function createGmailAdapter(): MailAdapter {
  initInboxSdk()
  return {
    name: 'gmail-inboxsdk',
    hasOpenThread: () => (thread !== null && !thread.destroyed) || legacy.hasOpenThread(),
    getSubject: () => {
      if (thread && !thread.destroyed) {
        const s = thread.getSubject().trim()
        if (s) return s
      }
      return legacy.getSubject()
    },
    getThread: () => {
      const messages = sdkThread()
      return messages.length ? messages : legacy.getThread()
    },
    getFullThread: async () => {
      try {
        const messages = await sdkFullThread()
        if (messages.length) return messages
      } catch (err) {
        console.warn('[emailito] full-thread load failed, using visible messages:', err)
      }
      return legacy.getThread()
    },
    insertIntoCompose: async (text) => {
      // A reply box is already open: insert there (SDK view, selector fallback).
      if (compose && !compose.destroyed) {
        insertDraftInto(compose.getBodyElement(), text)
        return 'inserted'
      }
      if ((await legacy.insertIntoCompose(text)) === 'inserted') return 'inserted'
      // None open — click Gmail's own Reply-all (or Reply) control and wait for
      // the inline editor to materialize. Opens the compose UI, never sends.
      const ctl = findReplyControl()
      if (!ctl) return 'failed'
      ctl.el.click()
      const box = await waitForComposeBox()
      if (!box) return 'failed'
      insertDraftInto(box, text)
      return ctl.all ? 'opened-reply-all' : 'opened-reply'
    },
    insertTarget: () => {
      if ((compose && !compose.destroyed) || findComposeBox()) return 'open-box'
      const ctl = findReplyControl()
      if (!ctl) return 'none'
      return ctl.all ? 'opens-reply-all' : 'opens-reply'
    },
  }
}
