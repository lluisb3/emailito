// Device capability probe for the `auto` engine. Runs in the content script,
// which shares the page's (secure-context) `navigator`, so it can ask for a
// real WebGPU adapter — the same check the on-device engine needs to succeed.
//
// A definitive answer is cached for the page session: asking for an adapter is
// cheap but not free, and a real yes/no doesn't change while the page lives.

let cached: boolean | null = null
let inFlight: Promise<boolean> | null = null

// A wedged WebGPU stack doesn't reject — requestAdapter() can simply never
// settle (Linux behind chrome://flags especially). try/catch can't rescue a
// promise that never settles, and `auto` awaits this answer before it can pick
// an engine, so an unbounded probe hangs the panel before a request even
// starts.
const PROBE_TIMEOUT_MS = 5_000

/** 'unknown' = the probe timed out; the device may still be fine. */
type ProbeResult = 'yes' | 'no' | 'unknown'

async function probe(): Promise<ProbeResult> {
  const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }
  if (!nav.gpu) return 'no'

  const TIMED_OUT = Symbol('timeout')
  try {
    const adapter = await Promise.race([
      nav.gpu.requestAdapter(),
      new Promise<typeof TIMED_OUT>((r) => setTimeout(() => r(TIMED_OUT), PROBE_TIMEOUT_MS)),
    ])
    if (adapter === TIMED_OUT) return 'unknown'
    return adapter != null ? 'yes' : 'no'
  } catch {
    return 'no'
  }
}

/**
 * True if this device can actually run the in-browser (WebGPU) model.
 *
 * A timeout answers "no" for this call — `auto` must pick a working engine now
 * rather than freeze — but it is deliberately NOT cached. Caching it would let
 * one slow cold-start (first adapter request after boot, driver still waking)
 * downgrade a perfectly capable machine to cloud for the rest of the page's
 * life. Only a definitive yes/no sticks; a timeout re-probes next time.
 */
export async function hasUsableWebGPU(): Promise<boolean> {
  if (cached !== null) return cached
  if (!inFlight) {
    inFlight = probe().then((r) => {
      inFlight = null
      if (r !== 'unknown') cached = r === 'yes'
      return r === 'yes'
    })
  }
  return inFlight
}
