import { getSettings, saveSettings } from '../core/settings'
import { isLoopbackUrl, pingOllama } from '../core/ollama'
import type { Settings, Tone } from '../core/types'

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T

// The Ollama model tags offered in the dropdown; anything else is "Custom…".
const OLLAMA_PRESETS = ['qwen2.5:7b', 'llama3.2:3b', 'gemma2:9b', 'qwen2.5:14b', 'qwen2.5:32b']

const modelSelect = () => $<HTMLSelectElement>('[data-el="ollamaModel"]')
const customInput = () => $<HTMLInputElement>('[data-el="ollamaModelCustom"]')

/** The model tag currently chosen (preset value, or the custom text). */
function currentModel(): string {
  const sel = modelSelect().value
  return sel === '__custom__' ? customInput().value.trim() : sel
}

/** Reflect the model choice into the custom field, the "ollama pull X" hint. */
function syncModelUi() {
  const isCustom = modelSelect().value === '__custom__'
  customInput().classList.toggle('hidden', !isCustom)
  $('[data-el="pullName"]').textContent = currentModel() || 'qwen2.5:7b'
}

async function load() {
  const s = await getSettings()
  ;(document.querySelector(`input[name="mode"][value="${s.mode}"]`) as HTMLInputElement).checked = true
  $<HTMLSelectElement>('[data-el="localModel"]').value = s.localModel
  $<HTMLInputElement>('[data-el="ollamaUrl"]').value = s.ollamaUrl
  if (OLLAMA_PRESETS.includes(s.ollamaModel)) {
    modelSelect().value = s.ollamaModel
  } else {
    modelSelect().value = '__custom__'
    customInput().value = s.ollamaModel
  }
  syncModelUi()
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
    ollamaModel: currentModel() || 'qwen2.5:7b',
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

function setStatus(cls: 'ok' | 'warn' | 'err', text: string) {
  const el = $('[data-el="ollamaStatus"]')
  el.className = `teststatus ${cls}`
  el.textContent = text
}

async function testConnection() {
  const url = $<HTMLInputElement>('[data-el="ollamaUrl"]').value.trim() || 'http://localhost:11434'
  const model = currentModel() || 'qwen2.5:7b'
  if (!isLoopbackUrl(url)) {
    setStatus('err', "Only a local Ollama (localhost / 127.0.0.1) is supported — remote/LAN servers aren't reachable yet.")
    return
  }
  setStatus('warn', 'Checking…')
  const res = await pingOllama(url)
  if (!res.ok) {
    setStatus(
      'err',
      "Can't reach Ollama. Make sure it's running AND started with OLLAMA_ORIGINS='chrome-extension://*' ollama serve " +
        '(the extension is blocked without it).',
    )
    return
  }
  // Ollama stores an untagged pull as ":latest"; normalize so "llama3.2" matches
  // "llama3.2:latest", while keeping distinct tags (7b vs 14b) separate.
  const norm = (t: string) => (t.includes(':') ? t : `${t}:latest`)
  const has = res.models.some((m) => norm(m) === norm(model))
  if (has) {
    setStatus('ok', `Connected ✓ — ${model} is installed and ready.`)
  } else if (res.models.length) {
    setStatus('warn', `Connected, but ${model} isn't installed. Run: ollama pull ${model}`)
  } else {
    setStatus('warn', `Connected, but no models are installed yet. Run: ollama pull ${model}`)
  }
}

modelSelect().addEventListener('change', syncModelUi)
customInput().addEventListener('input', syncModelUi)
$('[data-el="modelInfoBtn"]').addEventListener('click', () => {
  const btn = $('[data-el="modelInfoBtn"]')
  const open = btn.getAttribute('aria-expanded') === 'true'
  btn.setAttribute('aria-expanded', String(!open))
  $('[data-el="modelTable"]').classList.toggle('hidden', open)
})
$('[data-el="ollamaTest"]').addEventListener('click', () => void testConnection())
$('[data-el="save"]').addEventListener('click', () => void save())
void load()
