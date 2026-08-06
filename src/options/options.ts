import { getSettings, saveSettings } from '../core/settings'
import { isLoopbackUrl, pingOllama } from '../core/ollama'
import { ADAPTER_ERRORS } from '../core/webgpu'
import type {
  CheckLocalMessage,
  DeleteLocalMessage,
  LocalCheckResult,
  LocalDeleteResult,
  OffscreenMessage,
  WarmupHandoff,
  WarmupLocalMessage,
} from '../core/messages'
import type { Settings, Tone } from '../core/types'
import MODEL_VRAM from '../core/model-vram.json'

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T

// The Ollama model tags offered in the dropdown; anything else is "Custom…".
const OLLAMA_PRESETS = ['qwen2.5:7b', 'llama3.2:3b', 'gemma2:9b', 'qwen2.5:14b', 'qwen2.5:32b']

/**
 * The browser-engine dropdown: our words, WebLLM's numbers. Only the name and
 * the editorial note live here — every VRAM figure comes from
 * `model-vram.json`, regenerated from WebLLM's own model records on each build.
 * Hand-typed figures had already drifted (Phi 3.5 mini's f32 build needs 5.4 GB
 * where the label claimed 4), and a model the user can't fit is a bad first
 * experience that the label is supposed to prevent.
 */
const LOCAL_MODELS: { id: string; name: string; note?: string }[] = [
  { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 3B', note: 'default, recommended' },
  { id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC', name: 'Llama 3.2 3B' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', name: 'Phi 3.5 mini' },
  { id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 7B', note: 'best quality' },
  { id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC', name: 'Llama 3.1 8B', note: 'best quality' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', name: 'Llama 3.2 1B', note: 'fallback for weak GPUs' },
]

const vramTable: Record<string, number> = MODEL_VRAM

/** VRAM for the build this adapter would really load, in GB. */
function vramGb(id: string, f16: boolean): string | undefined {
  const mb = vramTable[f16 ? id : id.replace('q4f16_1', 'q4f32_1')]
  return mb === undefined ? undefined : (mb / 1024).toFixed(1)
}

function localModelName(id = $<HTMLSelectElement>('[data-el="localModel"]').value): string {
  return LOCAL_MODELS.find((m) => m.id === id)?.name ?? id
}

/**
 * (Re)build the model options. Called once with the nominal f16 figures so the
 * dropdown is never empty, then again once the adapter has answered — on a GPU
 * without f16 shader support the extension substitutes the f32 build, and its
 * larger appetite is the number that matters to that user.
 */
function renderLocalModels(f16: boolean) {
  const sel = $<HTMLSelectElement>('[data-el="localModel"]')
  const keep = sel.value
  sel.replaceChildren(
    ...LOCAL_MODELS.map(({ id, name, note }) => {
      const gb = vramGb(id, f16)
      const opt = document.createElement('option')
      opt.value = id
      opt.textContent = `${name}${note ? ` — ${note}` : ''}${gb ? ` (~${gb} GB VRAM)` : ''}`
      return opt
    }),
  )
  if (keep) sel.value = keep

  const note = $('[data-el="localVramNote"]')
  note.classList.toggle('hidden', f16)
  // Short, because the paragraph above already explains the substitution — this
  // only says it applies here, and that the figures listed are already adjusted.
  note.textContent = f16 ? '' : 'That applies to this GPU: the VRAM figures above are the f32 builds’ — the ones you will actually load.'
}

/**
 * Does this browser's adapter support f16 shaders? Only decides which VRAM
 * figures to print, so every uncertain answer (no WebGPU, no adapter, a probe
 * that never settles) falls back to the nominal f16 numbers rather than
 * asserting the f32 ones. The Test button, which runs in the document that
 * really loads the model, remains the authority.
 */
async function adapterHasF16(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features?: { has(f: string): boolean } } | null> } }).gpu
  if (!gpu) return true
  try {
    const TIMED_OUT = Symbol('timeout')
    const adapter = await Promise.race([
      gpu.requestAdapter().catch(() => null),
      new Promise<typeof TIMED_OUT>((r) => setTimeout(() => r(TIMED_OUT), 5_000)),
    ])
    if (adapter === TIMED_OUT || !adapter) return true
    return adapter.features?.has('shader-f16') ?? true
  } catch {
    return true
  }
}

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

function setStatus(target: 'ollamaStatus' | 'localStatus', cls: 'ok' | 'warn' | 'err', text: string) {
  const el = $(`[data-el="${target}"]`)
  el.className = `teststatus ${cls}`
  el.textContent = text
}

async function testConnection() {
  const url = $<HTMLInputElement>('[data-el="ollamaUrl"]').value.trim() || 'http://localhost:11434'
  const model = currentModel() || 'qwen2.5:7b'
  if (!isLoopbackUrl(url)) {
    setStatus('ollamaStatus', 'err', "Only a local Ollama (localhost / 127.0.0.1) is supported — remote/LAN servers aren't reachable yet.")
    return
  }
  setStatus('ollamaStatus', 'warn', 'Checking…')
  const res = await pingOllama(url)
  if (!res.ok) {
    setStatus(
      'ollamaStatus',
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
    setStatus('ollamaStatus', 'ok', `Connected ✓ — ${model} is installed and ready.`)
  } else if (res.models.length) {
    setStatus('ollamaStatus', 'warn', `Connected, but ${model} isn't installed. Run: ollama pull ${model}`)
  } else {
    setStatus('ollamaStatus', 'warn', `Connected, but no models are installed yet. Run: ollama pull ${model}`)
  }
}

const GB = 1024 ** 3
const ENGINE_UNREACHABLE =
  "The browser engine didn't answer. Reload the extension (chrome://extensions) and try again — if it keeps happening, use Ollama or Claude."

/**
 * The WebGPU counterpart of the Ollama test: can this browser reach a GPU, and
 * is the chosen model already downloaded. It never generates and never starts a
 * download — a test button that pulls 4 GB would be a trap.
 */
async function testBrowserEngine() {
  const btn = $<HTMLButtonElement>('[data-el="localTest"]')
  const model = $<HTMLSelectElement>('[data-el="localModel"]').value
  const name = localModelName()
  btn.disabled = true
  setStatus('localStatus', 'warn', 'Checking…')
  try {
    const msg: CheckLocalMessage = { type: 'CHECK_LOCAL', model }
    const res = (await chrome.runtime.sendMessage(msg)) as LocalCheckResult | undefined
    if (!res) {
      setStatus('localStatus', 'err', ENGINE_UNREACHABLE)
      return
    }
    if (!res.ok) {
      setStatus('localStatus', 'err', res.reason === 'unreachable' ? ENGINE_UNREACHABLE : ADAPTER_ERRORS[res.reason])
      return
    }

    const gpu = res.adapter ? ` (${res.adapter})` : ''
    const notes: string[] = []
    if (!res.f16) {
      notes.push(`This GPU adapter has no f16 shader support, so the f32 build is used instead — ${res.resolvedModel}.`)
    }
    if (res.vramMb) notes.push(`Needs ~${(res.vramMb / 1024).toFixed(1)} GB of VRAM to run.`)
    // Cache quota, not disk: Chrome caps what an extension may store, and a
    // download that runs out of it dies part-way through the first draft.
    const tight = res.storageFreeBytes !== undefined && res.vramMb !== undefined && res.storageFreeBytes < res.vramMb * 1024 * 1024
    if (tight) {
      notes.push(
        `Only ${(res.storageFreeBytes! / GB).toFixed(1)} GB of browser storage is free — that may not be enough to cache it.`,
      )
    }

    const detail = notes.length ? ` ${notes.join(' ')}` : ''
    if (res.cached === true) {
      setStatus(
        'localStatus',
        tight ? 'warn' : 'ok',
        `Ready ✓ — WebGPU works${gpu} and ${name} is already downloaded.${detail}`,
      )
    } else if (res.cached === false) {
      setStatus(
        'localStatus',
        'warn',
        `WebGPU works${gpu} ✓ — but ${name} isn't downloaded yet. The first draft downloads it once; later ones start instantly.${detail}`,
      )
    } else {
      setStatus(
        'localStatus',
        'warn',
        `WebGPU works${gpu} ✓ — couldn't read the model cache, so ${name} may still need downloading on the first draft.${detail}`,
      )
    }
  } finally {
    btn.disabled = false
  }
}

// --- "Download model now": the browser's `ollama pull` ---
//
// The offscreen document broadcasts load progress tagged with the requestId it
// was given, so this page listens for its own download directly instead of
// having the background relay it.

let warmup: { id: string; name: string; model: string } | null = null
/** Deadline for the first sign of life; cleared by the first status that arrives. */
let warmupTimer: ReturnType<typeof setTimeout> | undefined
const WARMUP_FIRST_STATUS_MS = 30_000

function endWarmup() {
  warmup = null
  clearTimeout(warmupTimer)
  warmupTimer = undefined
  $<HTMLButtonElement>('[data-el="localDownload"]').disabled = false
  $<HTMLButtonElement>('[data-el="localTest"]').disabled = false
}

async function downloadModel() {
  const model = $<HTMLSelectElement>('[data-el="localModel"]').value
  warmup = { id: crypto.randomUUID(), name: localModelName(model), model }
  $<HTMLButtonElement>('[data-el="localDownload"]').disabled = true
  $<HTMLButtonElement>('[data-el="localTest"]').disabled = true
  setStatus('localStatus', 'warn', `Preparing ${warmup.name}…`)
  warmupTimer = setTimeout(() => {
    setStatus('localStatus', 'err', ENGINE_UNREACHABLE)
    endWarmup()
  }, WARMUP_FIRST_STATUS_MS)

  const msg: WarmupLocalMessage = { type: 'WARMUP_LOCAL', requestId: warmup.id, model }
  const res = (await chrome.runtime.sendMessage(msg).catch(() => undefined)) as WarmupHandoff | undefined
  if (!res?.ok) {
    setStatus('localStatus', 'err', res?.message ?? ENGINE_UNREACHABLE)
    endWarmup()
  }
}

/**
 * "Remove download" — reclaim the disk. Confirmed first: the weights are
 * several gigabytes and getting them back means downloading them again, so a
 * misclick should not be able to cost that silently.
 */
async function removeDownloadedModel() {
  const model = $<HTMLSelectElement>('[data-el="localModel"]').value
  const name = localModelName(model)
  if (!confirm(`Delete the downloaded weights for ${name} from this browser?\n\nDrafting with it again re-downloads them.`)) return

  const buttons = ['localRemove', 'localDownload', 'localTest'] as const
  for (const b of buttons) $<HTMLButtonElement>(`[data-el="${b}"]`).disabled = true
  setStatus('localStatus', 'warn', `Removing ${name}…`)
  try {
    const msg: DeleteLocalMessage = { type: 'DELETE_LOCAL', model }
    const res = (await chrome.runtime.sendMessage(msg).catch(() => undefined)) as LocalDeleteResult | undefined
    if (!res) setStatus('localStatus', 'err', ENGINE_UNREACHABLE)
    else if (!res.ok) setStatus('localStatus', 'err', res.message)
    else if (res.entriesRemoved === 0) {
      setStatus('localStatus', 'warn', `Nothing to remove — ${name} isn't in this browser's cache.`)
    } else if (!res.verifiedGone) {
      // The sweep deleted something but the model still reports as cached: say
      // so rather than claim a success the re-check didn't back up.
      setStatus(
        'localStatus',
        'err',
        `Removed ${res.entriesRemoved} file(s), but ${name} still reports as cached. Try again, or clear the extension's site data.`,
      )
    } else {
      const kept = res.keptLoaded ? ' The copy already in memory stays until the current draft finishes.' : ''
      setStatus('localStatus', 'ok', `Removed ✓ — ${name} deleted from this browser (${res.entriesRemoved} files).${kept}`)
    }
  } finally {
    for (const b of buttons) $<HTMLButtonElement>(`[data-el="${b}"]`).disabled = false
  }
}

chrome.runtime.onMessage.addListener((m: OffscreenMessage, sender) => {
  if (sender.id !== chrome.runtime.id) return // only our own extension's contexts
  if (!warmup || m?.requestId !== warmup.id) return
  if (m.type === 'LOCAL_STATUS') {
    clearTimeout(warmupTimer) // it's alive; the load owns the timeline now
    warmupTimer = undefined
    // WebLLM's own words ("Fetching param cache[15/38]: 1200MB fetched…") —
    // more informative during a multi-gigabyte download than anything generic.
    const pct = typeof m.progress === 'number' ? `${Math.round(m.progress * 100)}% — ` : ''
    setStatus('localStatus', 'warn', `${pct}${m.text}`)
  } else if (m.type === 'LOCAL_READY') {
    const substituted = m.model === warmup.model ? '' : ` (${m.model})`
    setStatus(
      'localStatus',
      'ok',
      `Ready ✓ — ${warmup.name} is downloaded${substituted} and loaded. Drafts start without a wait.`,
    )
    endWarmup()
  } else if (m.type === 'LOCAL_ERROR') {
    setStatus('localStatus', 'err', m.message)
    endWarmup()
  }
})

modelSelect().addEventListener('change', syncModelUi)
customInput().addEventListener('input', syncModelUi)
$('[data-el="modelInfoBtn"]').addEventListener('click', () => {
  const btn = $('[data-el="modelInfoBtn"]')
  const open = btn.getAttribute('aria-expanded') === 'true'
  btn.setAttribute('aria-expanded', String(!open))
  $('[data-el="modelTable"]').classList.toggle('hidden', open)
})
$('[data-el="ollamaTest"]').addEventListener('click', () => void testConnection())
$('[data-el="localTest"]').addEventListener('click', () => void testBrowserEngine())
$('[data-el="localDownload"]').addEventListener('click', () => void downloadModel())
$('[data-el="localRemove"]').addEventListener('click', () => void removeDownloadedModel())
// A model change invalidates the last verdict (different weights, different
// cache entry) — clear it rather than leave a stale "Ready ✓" under a new pick.
// Never while a download is running: that line is its only progress indicator.
$('[data-el="localModel"]').addEventListener('change', () => {
  if (!warmup) setStatus('localStatus', 'ok', '')
})
$('[data-el="save"]').addEventListener('click', () => void save())
// Populate the model dropdown before load() restores the saved choice into it,
// then correct the VRAM figures once the adapter says whether it has f16.
renderLocalModels(true)
void load()
void adapterHasF16().then(renderLocalModels)
