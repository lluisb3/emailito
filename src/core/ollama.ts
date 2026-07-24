// Ollama engine: talks to a local Ollama server (default http://localhost:11434).
// Fully on-device — the email goes browser -> localhost and never leaves the
// machine. Ollama uses the GPU natively (CUDA/ROCm) and runs larger models than
// in-browser WebLLM, which makes it the best on-device option on Linux desktops.
//
// Runs in the background service worker so it isn't subject to Gmail's page CSP.
// Requires the extension to hold host_permissions for the Ollama URL, and Ollama
// to allow the extension origin (OLLAMA_ORIGINS) — see the error hints below.

import { readLines } from './stream'
import type { ErrorCode } from './messages'

export interface OllamaResult {
  text: string
}

/**
 * emailito only holds host permissions for loopback, so any non-localhost Ollama
 * URL is blocked by the browser and would otherwise be misreported as "Ollama
 * isn't running". Remote/LAN servers aren't supported yet.
 */
export function isLoopbackUrl(url: string): boolean {
  try {
    const h = new URL(url).hostname.replace(/^\[|\]$/g, '')
    return h === 'localhost' || h === '127.0.0.1' || h === '::1'
  } catch {
    return false
  }
}

/** An Ollama failure with a machine-readable code so the UI can react. */
export class OllamaError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.name = 'OllamaError'
    this.code = code
  }
}

/**
 * Detect an out-of-memory / model-too-large failure from an Ollama error string.
 * Ollama phrases these as "requires more system memory…", CUDA OOM, or malloc
 * failures depending on CPU vs GPU.
 */
function isMemoryError(s: string): boolean {
  return /more (system )?memory|out of memory|not enough memory|failed to allocate|cudamalloc|vram/i.test(s)
}

function memoryMessage(model: string): string {
  return (
    `"${model}" needs more memory than this machine has free. ` +
    `Pick a lighter model in emailito settings — e.g. qwen2.5:7b (~6 GB) or llama3.2:3b (~3 GB).`
  )
}

function unreachableError(base: string): OllamaError {
  return new OllamaError(
    'ollama-unreachable',
    `Couldn't reach Ollama at ${base}. Is it running? Start it with "ollama serve" ` +
      `and allow the extension by launching it as: OLLAMA_ORIGINS='chrome-extension://*' ollama serve`,
  )
}

/** Result of a lightweight reachability probe for the settings page. */
export type OllamaPing =
  | { ok: true; models: string[] }
  | { ok: false; reason: 'unreachable' | 'forbidden'; detail?: string }

/**
 * Probe the Ollama server for the settings "Test connection" button.
 * Lists installed models via /api/tags so the UI can confirm the chosen model
 * is actually pulled. A blocked cross-origin request (Ollama started without
 * OLLAMA_ORIGINS) surfaces to the browser as a network failure, so a failed
 * fetch can mean either "not running" or "running but not allowing the
 * extension" — the caller shows a hint covering both.
 */
export async function pingOllama(baseUrl: string): Promise<OllamaPing> {
  const base = baseUrl.replace(/\/+$/, '')
  let res: Response
  try {
    // Same fail-fast rationale as the probe in generateOllama: a hung connect
    // would leave the settings button spinning for minutes.
    res = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) })
  } catch {
    return { ok: false, reason: 'unreachable' }
  }
  if (res.status === 403) return { ok: false, reason: 'forbidden' }
  if (!res.ok) return { ok: false, reason: 'unreachable', detail: `HTTP ${res.status}` }
  try {
    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> }
    const models = (data.models ?? []).map((m) => m.name || m.model || '').filter(Boolean)
    return { ok: true, models }
  } catch {
    return { ok: true, models: [] }
  }
}

export async function generateOllama(
  opts: { baseUrl: string; model: string; system: string; user: string; signal?: AbortSignal },
  onDelta?: (text: string) => void,
  onStatus?: (text: string) => void,
): Promise<OllamaResult> {
  const base = opts.baseUrl.replace(/\/+$/, '')

  // Plain error (no 'unreachable' code, so the panel shows it inline rather than
  // the "start Ollama" setup card, which wouldn't help here).
  if (!isLoopbackUrl(base)) {
    throw new Error(
      `emailito can only reach Ollama running on this machine (localhost). ` +
        `Remote/LAN servers like ${base} aren't supported yet — change the Server URL in settings.`,
    )
  }

  // Probe the server before the real request, with a hard 3s timeout. Two jobs:
  // 1) Fail FAST when the server is down. A refused connect throws instantly,
  //    but a HUNG one (something half-dead still holding the port, a firewall
  //    dropping instead of rejecting) would otherwise leave the panel on
  //    "Connecting…" for the browser's multi-minute TCP connect timeout before
  //    the setup card appears.
  // 2) See whether the model is already resident in memory. If not, /api/chat
  //    has to load it into the GPU first (~10s+), so show an honest status
  //    instead of "Writing…" (which looks frozen during the load).
  let ps: Response
  try {
    ps = await fetch(`${base}/api/ps`, {
      signal: opts.signal ? AbortSignal.any([opts.signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000),
    })
  } catch (err) {
    if (opts.signal?.aborted) throw err // user hit Stop, not a server problem
    throw unreachableError(base)
  }
  if (ps.ok) {
    try {
      const data = (await ps.json()) as { models?: Array<{ name?: string; model?: string }> }
      const loaded = (data.models ?? []).some((m) => m.name === opts.model || m.model === opts.model)
      onStatus?.(
        loaded
          ? 'Writing your reply…'
          : `Loading ${opts.model} into memory — small models take seconds, big ones a few minutes (first run only)…`,
      )
    } catch {
      /* status probe is best-effort; ignore a malformed body */
    }
  }

  let res: Response
  try {
    res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: opts.model,
        stream: true,
        // Keep the model resident for 30 min so repeat replies skip the cold load.
        keep_alive: '30m',
        // num_ctx: Ollama's default context (2-4k tokens) silently clips long
        // prompts; 8k fits the capped thread (see prompt.ts capThread) + output.
        options: { temperature: 0.6, num_ctx: 8192 },
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
      signal: opts.signal,
    })
  } catch (err) {
    if (opts.signal?.aborted) throw err
    throw unreachableError(base)
  }

  if (res.status === 403) {
    throw new OllamaError(
      'ollama-forbidden',
      `Ollama refused the request (403). Allow the extension origin by restarting Ollama with ` +
        `OLLAMA_ORIGINS='chrome-extension://*' ollama serve (or set it in the Ollama config).`,
    )
  }
  if (res.status === 404) {
    throw new OllamaError(
      'ollama-notfound',
      `Model "${opts.model}" isn't installed in Ollama. Run: ollama pull ${opts.model}`,
    )
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    if (isMemoryError(body)) throw new OllamaError('ollama-memory', memoryMessage(opts.model))
    throw new Error(`Ollama error (${res.status}): ${body || res.statusText}`)
  }

  // Ollama streams NDJSON: one JSON object per line with a partial message.
  // Thinking models (e.g. qwen3) emit <think>…</think> first; we compute the
  // "visible" text (reasoning removed) after each chunk and emit only the new
  // suffix, so the reasoning never appears — even mid-stream while the block is
  // still open.
  let raw = ''
  let emitted = ''
  let announcedThinking = false
  for await (const line of readLines(res)) {
    let obj: { message?: { content?: string; thinking?: string }; done?: boolean; error?: string }
    try {
      obj = JSON.parse(line)
    } catch {
      continue
    }
    if (obj.error) {
      if (isMemoryError(obj.error)) throw new OllamaError('ollama-memory', memoryMessage(opts.model))
      throw new Error(`Ollama error: ${obj.error}`)
    }
    const piece = obj.message?.content
    if (!piece) {
      // Reasoning models stream their thinking in a separate field before any
      // answer. Surface that so the panel doesn't look frozen during the wait.
      if (obj.message?.thinking && !announcedThinking) {
        announcedThinking = true
        onStatus?.('Model is thinking… (the reply will stream in shortly)')
      }
      continue
    }
    raw += piece
    const visible = visibleFromRaw(raw)
    // Hold back a trailing partial that might be the start of a "<think>" tag
    // (e.g. a lone "<"): if we emitted it and it later completed into a think
    // block, visibleFromRaw would delete it and `emitted` would stop being a
    // prefix of `visible`, so the next slice would splice garbage into the draft.
    const safeLen = visible.length - openTagHeldBack(visible)
    if (safeLen > emitted.length) {
      onDelta?.(visible.slice(emitted.length, safeLen))
      emitted = visible.slice(0, safeLen)
    }
  }

  const text = visibleFromRaw(raw).trim()
  if (!text) throw new Error('Ollama returned an empty reply.')
  return { text }
}

/**
 * Number of trailing characters of `visible` that form an incomplete "<think>"
 * opening tag (e.g. "<", "<th") and must not be streamed yet — they may turn
 * out to be a reasoning block that gets removed. Returns 0 when the tail is
 * ordinary text (e.g. "a < b", where "< b" is not a tag prefix).
 */
function openTagHeldBack(visible: string): number {
  const tag = '<think>'
  const lower = visible.toLowerCase()
  for (let k = Math.min(tag.length - 1, visible.length); k > 0; k--) {
    if (lower.endsWith(tag.slice(0, k))) return k
  }
  return 0
}

/**
 * Given the raw text so far, return the user-visible portion with reasoning
 * removed: closed <think>…</think> blocks are dropped, and an unclosed trailing
 * <think> (still being written) is hidden until it closes.
 */
function visibleFromRaw(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/gi, '')
  const open = s.toLowerCase().lastIndexOf('<think>')
  if (open !== -1) s = s.slice(0, open) // unclosed think block at the end — hide it
  return s.replace(/<\/?think>/gi, '')
}
