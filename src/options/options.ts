import { getSettings, saveSettings } from '../core/settings'
import type { Settings, Tone } from '../core/types'

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T

async function load() {
  const s = await getSettings()
  ;(document.querySelector(`input[name="mode"][value="${s.mode}"]`) as HTMLInputElement).checked = true
  $<HTMLSelectElement>('[data-el="localModel"]').value = s.localModel
  $<HTMLInputElement>('[data-el="ollamaUrl"]').value = s.ollamaUrl
  $<HTMLInputElement>('[data-el="ollamaModel"]').value = s.ollamaModel
  $<HTMLInputElement>('[data-el="anthropicKey"]').value = s.anthropicKey
  $<HTMLSelectElement>('[data-el="cloudModel"]').value = s.cloudModel
  $<HTMLSelectElement>('[data-el="tone"]').value = s.tone
  $<HTMLInputElement>('[data-el="userName"]').value = s.userName
  $<HTMLTextAreaElement>('[data-el="signature"]').value = s.signature
}

async function save() {
  const mode = (document.querySelector('input[name="mode"]:checked') as HTMLInputElement)?.value as Settings['mode']
  const patch: Partial<Settings> = {
    mode: mode ?? 'local',
    localModel: $<HTMLSelectElement>('[data-el="localModel"]').value,
    ollamaUrl: $<HTMLInputElement>('[data-el="ollamaUrl"]').value.trim() || 'http://localhost:11434',
    ollamaModel: $<HTMLInputElement>('[data-el="ollamaModel"]').value.trim() || 'llama3.2',
    anthropicKey: $<HTMLInputElement>('[data-el="anthropicKey"]').value.trim(),
    cloudModel: $<HTMLSelectElement>('[data-el="cloudModel"]').value,
    tone: $<HTMLSelectElement>('[data-el="tone"]').value as Tone,
    userName: $<HTMLInputElement>('[data-el="userName"]').value.trim(),
    signature: $<HTMLTextAreaElement>('[data-el="signature"]').value,
  }
  await saveSettings(patch)
  const saved = $('[data-el="saved"]')
  saved.textContent = 'Saved ✓'
  setTimeout(() => (saved.textContent = ''), 2000)
}

$('[data-el="save"]').addEventListener('click', () => void save())
void load()
