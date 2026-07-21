// Outlook add-in settings. The task pane is a plain web app (no chrome.storage),
// so we persist to localStorage. Reuses the shared Settings shape/defaults from
// the extension's core so the two clients stay in sync.
import { DEFAULT_SETTINGS, type Settings } from '../src/core/types'

const KEY = 'emailito.settings'

export function getSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    return { ...DEFAULT_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}
