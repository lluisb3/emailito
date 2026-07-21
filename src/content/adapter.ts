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
  /** The person being replied to (sender of the latest message), for tone memory. */
  getContact(): string | undefined
  /** Insert the draft into an open reply box; false if none is open. */
  insertIntoCompose(text: string): boolean
}
