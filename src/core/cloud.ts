// Cloud engine: calls Anthropic's Messages API directly from the extension's
// background service worker, using the USER'S OWN key. There is no server of
// ours in the path — the request goes browser -> Anthropic and nowhere else.
//
// Privacy note (surfaced to the user in the UI, not just here): in cloud mode
// the email is processed in plaintext on Anthropic's servers to generate the
// reply. Anthropic's commercial API does not train on API inputs by default.
// This is a contractual guarantee, not a cryptographic one — which is exactly
// why `local` mode is the default.

import { readLines } from './stream'

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'

export interface CloudResult {
  text: string
  /** True if the model hit the output-token cap and the reply is cut off. */
  truncated?: boolean
}

/**
 * Streams a reply from Anthropic's Messages API. `onDelta` fires with each text
 * fragment as it arrives; the full text is also returned. Uses the user's own
 * key directly (no server of ours in the path).
 */
export async function generateCloud(
  opts: { apiKey: string; model: string; system: string; user: string; signal?: AbortSignal },
  onDelta?: (text: string) => void,
): Promise<CloudResult> {
  if (!opts.apiKey) {
    throw new Error('No Anthropic API key set. Add one in emailito settings, or switch to on-device mode.')
  }

  const res = await fetch(ANTHROPIC_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': opts.apiKey,
      'anthropic-version': '2023-06-01',
      // Required to call the API from a browser context.
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: opts.model,
      max_tokens: 2048,
      stream: true,
      // Without this, claude-sonnet-5 runs adaptive thinking by default; the
      // invisible thinking tokens count against max_tokens (silent pause, then
      // a truncated draft on complex threads). Short-form drafting doesn't
      // need it. Accepted by every model in the settings dropdown.
      thinking: { type: 'disabled' },
      system: opts.system,
      messages: [{ role: 'user', content: opts.user }],
    }),
    signal: opts.signal,
  })

  // Errors (bad key, bad model, rate limit) come back as a normal JSON body,
  // not an SSE stream.
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    let detail = body
    try {
      detail = JSON.parse(body)?.error?.message ?? body
    } catch {
      /* keep raw body */
    }
    throw new Error(`Anthropic API error (${res.status}): ${detail || res.statusText}`)
  }

  let text = ''
  let truncated = false
  for await (const line of readLines(res)) {
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    let evt: {
      type?: string
      delta?: { type?: string; text?: string; stop_reason?: string }
      error?: { message?: string }
    }
    try {
      evt = JSON.parse(payload)
    } catch {
      continue
    }
    if (evt.type === 'error') {
      throw new Error(`Anthropic stream error: ${evt.error?.message ?? 'unknown'}`)
    }
    // message_delta carries the final stop_reason; 'max_tokens' means the reply
    // was cut off at the cap rather than finishing on its own.
    if (evt.type === 'message_delta' && evt.delta?.stop_reason === 'max_tokens') {
      truncated = true
    }
    if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta') {
      const piece = evt.delta.text ?? ''
      if (piece) {
        text += piece
        onDelta?.(piece)
      }
    }
  }

  text = text.trim()
  if (!text) throw new Error('Anthropic returned an empty reply.')
  return { text, truncated }
}
