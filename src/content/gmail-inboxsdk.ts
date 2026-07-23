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
import { gmailAdapter as legacy } from './gmail-dom'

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
 * "Expand all" control (`img.gx`, the same hook InboxSDK's internals key on)
 * and then waits for the SDK to report every message loaded. `.kQ` marks
 * Gmail's still-collapsed message stubs; the class disappears as they load.
 * Visibly expands the thread for the user — Gmail's own affordance, harmless.
 */
async function sdkFullThread(): Promise<ThreadMessage[]> {
  if (!thread || thread.destroyed) return []

  const expandAll = document.querySelector('img.gx')?.closest('[role="button"]')
  if (expandAll instanceof HTMLElement) expandAll.click()

  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const tv = thread
    if (!tv || tv.destroyed) return []
    const allLoaded = tv.getMessageViewsAll().every((mv) => mv.isLoaded())
    const stubsGone = document.querySelector('.kQ') === null
    if (allLoaded && stubsGone) break
    await new Promise((r) => setTimeout(r, 200))
  }
  // On timeout, summarize whatever managed to load.
  return sdkThread()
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
    insertIntoCompose: (text) => {
      if (compose && !compose.destroyed) {
        insertDraftInto(compose.getBodyElement(), text)
        return true
      }
      return legacy.insertIntoCompose(text)
    },
  }
}
