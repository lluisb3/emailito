// Reads a fetch Response body as a stream of text lines. Used by the cloud
// (SSE) and Ollama (NDJSON) engines to consume incremental output. Works in the
// background service worker (Response.body is a ReadableStream there).

export async function* readLines(res: Response): AsyncGenerator<string> {
  const reader = res.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nl).replace(/\r$/, '')
      buffer = buffer.slice(nl + 1)
      if (line) yield line
    }
  }
  const tail = buffer.trim()
  if (tail) yield tail
}
