// Ollama engine: talks to a local Ollama server (default http://localhost:11434).
// Fully on-device — the email goes browser -> localhost and never leaves the
// machine. Ollama uses the GPU natively (CUDA/ROCm) and runs larger models than
// in-browser WebLLM, which makes it the best on-device option on Linux desktops.
//
// Runs in the background service worker so it isn't subject to Gmail's page CSP.
// Requires the extension to hold host_permissions for the Ollama URL, and Ollama
// to allow the extension origin (OLLAMA_ORIGINS) — see the error hints below.

import { readLines } from './stream'

export interface OllamaResult {
  text: string
}

export async function generateOllama(
  opts: { baseUrl: string; model: string; system: string; user: string; signal?: AbortSignal },
  onDelta?: (text: string) => void,
  onStatus?: (text: string) => void,
): Promise<OllamaResult> {
  const base = opts.baseUrl.replace(/\/+$/, '')
  let res: Response
  try {
    res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: opts.model,
        stream: true,
        options: { temperature: 0.6 },
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
      signal: opts.signal,
    })
  } catch {
    throw new Error(
      `Couldn't reach Ollama at ${base}. Is it running? Start it with "ollama serve" ` +
        `and allow the extension by launching it as: OLLAMA_ORIGINS='*' ollama serve`,
    )
  }

  if (res.status === 403) {
    throw new Error(
      `Ollama refused the request (403). Allow the extension origin by restarting Ollama with ` +
        `OLLAMA_ORIGINS='*' ollama serve (or set it in the Ollama config).`,
    )
  }
  if (res.status === 404) {
    throw new Error(
      `Model "${opts.model}" isn't installed in Ollama. Run: ollama pull ${opts.model}`,
    )
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '')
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
    if (obj.error) throw new Error(`Ollama error: ${obj.error}`)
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
    if (visible.length > emitted.length) {
      onDelta?.(visible.slice(emitted.length))
      emitted = visible
    }
  }

  const text = visibleFromRaw(raw).trim()
  if (!text) throw new Error('Ollama returned an empty reply.')
  return { text }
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
