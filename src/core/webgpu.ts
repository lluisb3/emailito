// What can go wrong before the in-browser (Browser/WebGPU) engine even starts,
// and what to tell the user about it.
//
// Lives in core because two places need the same words: the offscreen document
// (a failure mid-draft, surfaced in the panel) and the settings page's "Test
// browser engine" button. One copy, so the two can't drift apart.

/** Why a WebGPU adapter could not be obtained. */
export type WebGpuFailure =
  | 'no-webgpu' // navigator.gpu missing — browser has no WebGPU at all
  | 'no-adapter' // WebGPU present but the device offers no usable adapter
  | 'timeout' // requestAdapter() never settled: the graphics stack is wedged

export const ADAPTER_ERRORS: Record<WebGpuFailure, string> = {
  'no-webgpu':
    "This browser doesn't expose WebGPU, so the in-browser (Browser) engine can't run. " +
    'Use Ollama or Claude, or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
  'no-adapter':
    "This device can't run the in-browser (Browser) engine — no WebGPU GPU adapter is available. " +
    'Use Ollama or Claude (both work now), or on Linux enable chrome://flags/#enable-unsafe-webgpu and #enable-vulkan, then relaunch.',
  timeout:
    "WebGPU stopped responding on this machine — the graphics driver never answered, so the in-browser engine can't start. " +
    'Restart Chrome and try again, or use Ollama or Claude in the meantime.',
}
