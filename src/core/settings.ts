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
 * One-time migration for users updating from a build whose default ollamaModel
 * was 'llama3.2:3b'. If they never explicitly saved a model, the 0.5 default
 * bump to qwen2.5:7b would silently switch them to a model they haven't pulled
 * (or can't fit) and break drafting. Pin the old default so only NEW installs
 * get the new one.
 */
export async function migrateOllamaDefaultOnUpdate(): Promise<void> {
  const stored = await chrome.storage.local.get(KEY)
  const s = stored[KEY] as Partial<Settings> | undefined
  if (!s || s.ollamaModel === undefined) {
    await chrome.storage.local.set({ [KEY]: { ...(s ?? {}), ollamaModel: 'llama3.2:3b' } })
  }
}

export function onSettingsChanged(cb: (s: Settings) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) {
      cb({ ...DEFAULT_SETTINGS, ...(changes[KEY].newValue as Partial<Settings>) })
    }
  })
}
