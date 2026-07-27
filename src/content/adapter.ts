// A mail client the content script can drive. Gmail and Outlook-web each provide
// an implementation; the entry picks one by hostname. Keeps all site-specific
// (brittle) DOM logic behind one small interface.
import type { ThreadMessage } from '../core/types'

export interface MailAdapter {
  /** For logging/status only. */
  name: string
  /** True if there's an open email/thread we can read. */
  hasOpenThread(): boolean
  /** Subject of the open conversation ('' if unknown). */
  getSubject(): string
  /** The visible messages of the open thread, oldest first. */
  getThread(): ThreadMessage[]
  /**
   * All messages of the open thread, loading collapsed ones where the client
   * supports it (may visibly expand the thread in the UI). Falls back to the
   * same result as getThread() where full loading isn't possible.
   */
  getFullThread(): Promise<ThreadMessage[]>
  /**
   * Insert the draft into a reply box, opening one first if none is open (where
   * the client supports it). The outcome says where the draft landed so the UI
   * can tell the user — especially that an auto-opened reply is a reply to ALL.
   */
  insertIntoCompose(text: string): Promise<InsertOutcome>
}

/** Where insertIntoCompose landed the draft. */
export type InsertOutcome =
  /** A reply box was already open; inserted there. */
  | 'inserted'
  /** No box was open: clicked the client's own Reply-all control, then inserted. */
  | 'opened-reply-all'
  /** No box was open and the thread has a single counterpart: clicked plain Reply. */
  | 'opened-reply'
  /** No box open and none could be opened — nothing was inserted. */
  | 'failed'
