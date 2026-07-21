// Per-contact tone memory: remembers which tone the user last used when replying
// to each contact, so emailito can pre-select it next time. Stored locally in the
// extension (chrome.storage.local), keyed by the contact's email (or name).
import type { Tone } from './types'

const KEY = 'emailito.toneMemory'

/** Normalise a "From" value to a stable key: the email if present, else the name. */
function normalize(contact: string): string {
  const email = contact.match(/[\w.+-]+@[\w.-]+\.\w+/)
  return (email ? email[0] : contact).trim().toLowerCase()
}

async function readMap(): Promise<Record<string, Tone>> {
  const stored = await chrome.storage.local.get(KEY)
  return (stored[KEY] as Record<string, Tone> | undefined) ?? {}
}

/** The tone last used for this contact, or null if none remembered. */
export async function getRememberedTone(contact: string | undefined): Promise<Tone | null> {
  if (!contact) return null
  const key = normalize(contact)
  if (!key) return null
  const map = await readMap()
  return map[key] ?? null
}

/** Remember the tone used for this contact (no-op if unchanged). */
export async function rememberTone(contact: string | undefined, tone: Tone): Promise<void> {
  if (!contact) return
  const key = normalize(contact)
  if (!key) return
  const map = await readMap()
  if (map[key] === tone) return
  map[key] = tone
  await chrome.storage.local.set({ [KEY]: map })
}
