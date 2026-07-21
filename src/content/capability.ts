// Device capability probe for the `auto` engine. Runs in the content script,
// which shares the page's (secure-context) `navigator`, so it can ask for a
// real WebGPU adapter — the same check the on-device engine needs to succeed.
//
// Cached after the first probe: requesting an adapter is cheap but not free, and
// the answer doesn't change within a page session.

let cached: boolean | null = null
let inFlight: Promise<boolean> | null = null

async function probe(): Promise<boolean> {
  const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }
  if (!nav.gpu) return false
  try {
    const adapter = await nav.gpu.requestAdapter()
    return adapter != null
  } catch {
    return false
  }
}

/** True if this device can actually run the in-browser (WebGPU) model. */
export async function hasUsableWebGPU(): Promise<boolean> {
  if (cached !== null) return cached
  if (!inFlight) inFlight = probe().then((r) => (cached = r))
  return inFlight
}
