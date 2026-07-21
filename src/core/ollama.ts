// Ollama engine: talks to a local Ollama server (default http://localhost:11434).
// Fully on-device — the email goes browser -> localhost and never leaves the
// machine. Ollama uses the GPU natively (CUDA/ROCm) and runs larger models than
// in-browser WebLLM, which makes it the best on-device option on Linux desktops.
//
// Runs in the background service worker so it isn't subject to Gmail's page CSP.
// Requires the extension to hold host_permissions for the Ollama URL, and Ollama
// to allow the extension origin (OLLAMA_ORIGINS) — see the error hints below.

export interface OllamaResult {
  text: string
}

export async function generateOllama(opts: {
  baseUrl: string
  model: string
  system: string
  user: string
}): Promise<OllamaResult> {
  const base = opts.baseUrl.replace(/\/+$/, '')
  let res: Response
  try {
    res = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: opts.model,
        stream: false,
        options: { temperature: 0.6 },
        messages: [
          { role: 'system', content: opts.system },
          { role: 'user', content: opts.user },
        ],
      }),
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

  const data = (await res.json()) as { message?: { content?: string } }
  // Thinking models (e.g. qwen3) emit <think>…</think> reasoning; strip it so it
  // doesn't leak into the drafted email.
  const text = stripThinking(data.message?.content ?? '').trim()
  if (!text) throw new Error('Ollama returned an empty reply.')
  return { text }
}

function stripThinking(s: string): string {
  return s
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .trim()
}
