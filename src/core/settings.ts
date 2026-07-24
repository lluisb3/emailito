import { DEFAULT_SETTINGS, type Settings } from './types'

const KEY = 'emailito.settings'

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(KEY)
  return { ...DEFAULT_SETTINGS, ...(stored[KEY] as Partial<Settings> | undefined) }
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings()
  const next = { ...current, ...patch }
  await chrome.storage.local.set({ [KEY]: next })
  return next
}

/**
 * One-time migration for users updating from a pre-0.5 build, whose default
 * ollamaModel was 'llama3.2:3b'. If they never explicitly saved a model, the
 * 0.5 default bump to qwen2.5:7b would silently switch them to a model they
 * haven't pulled (or can't fit) and break drafting. Pin the old default so
 * only NEW installs get the new one.
 *
 * Gated on the version being updated FROM: without the check, every future
 * update would pin 'llama3.2:3b' onto users who installed 0.5+ and have been
 * running the qwen2.5:7b default all along. Skipped when previousVersion is
 * missing/unparseable — mis-pinning is worse than not migrating.
 */
export async function migrateOllamaDefaultOnUpdate(previousVersion?: string): Promise<void> {
  const [major, minor] = (previousVersion ?? '').split('.').map(Number)
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return
  if (major > 0 || minor >= 5) return

  const stored = await chrome.storage.local.get(KEY)
  const s = stored[KEY] as Partial<Settings> | undefined
  if (!s || s.ollamaModel === undefined) {
    await chrome.storage.local.set({ [KEY]: { ...(s ?? {}), ollamaModel: 'llama3.2:3b' } })
  }
}

/**
 * Per-contact tone memory was removed in 0.5.2 to honor the "never remembers
 * your email" promise, but installs that ran an older build still carry the
 * persisted map of correspondent addresses. Delete it on update — idempotent,
 * and required for the privacy claim to hold for upgrading users.
 */
export async function cleanupLegacyStorageOnUpdate(): Promise<void> {
  await chrome.storage.local.remove('emailito.toneMemory')
}

export function onSettingsChanged(cb: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) {
      cb({ ...DEFAULT_SETTINGS, ...(changes[KEY].newValue as Partial<Settings>) })
    }
  })
}
