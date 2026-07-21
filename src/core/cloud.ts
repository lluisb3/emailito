// Cloud engine: calls Anthropic's Messages API directly from the extension's
// background service worker, using the USER'S OWN key. There is no server of
// ours in the path — the request goes browser -> Anthropic and nowhere else.
//
// Privacy note (surfaced to the user in the UI, not just here): in cloud mode
// the email is processed in plaintext on Anthropic's servers to generate the
// reply. Anthropic's commercial API does not train on API inputs by default.
// This is a contractual guarantee, not a cryptographic one — which is exactly
// why `local` mode is the default.

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'

export interface CloudResult {
  text: string
}

export async function generateCloud(opts: {
  apiKey: string
  model: string
  system: string
  user: string
}): Promise<CloudResult> {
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
      max_tokens: 1024,
      system: opts.system,
      messages: [{ role: 'user', content: opts.user }],
    }),
  })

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

  const data = (await res.json()) as {
    content?: Array<{ type: string; text?: string }>
  }
  const text = (data.content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('')
    .trim()

  if (!text) throw new Error('Anthropic returned an empty reply.')
  return { text }
}
