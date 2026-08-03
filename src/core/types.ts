// Shared domain types for emailito.

/**
 * Which engine drafts the reply.
 * - `auto`   = pick the best private option for this device: on-device (WebLLM)
 *              if the device has a usable GPU, else Cloud with clear disclosure.
 * - `local`  = in-browser model via WebGPU/WebLLM (fully on-device)
 * - `ollama` = local Ollama app over http://localhost (on-device, GPU-native)
 * - `cloud`  = Anthropic API, user's own key
 *
 * `auto` is resolved to a concrete engine in the content script (which can probe
 * WebGPU) before the request reaches the background; the background never sees it.
 */
export type Mode = 'auto' | 'local' | 'ollama' | 'cloud'

/** The concrete engines the background router knows how to run. */
export type ResolvedMode = Exclude<Mode, 'auto'>

export type Tone =
  | 'professional'
  | 'friendly'
  | 'concise'
  | 'warm'
  | 'formal'
  | 'direct'

/** A single message extracted from the open Gmail thread. */
export interface ThreadMessage {
  from?: string
  text: string
}

/** What the model is asked to produce: a reply draft or a thread summary. */
export type Task = 'reply' | 'summary'

/** Everything needed to draft a reply — assembled entirely in the content script. */
export interface DraftRequest {
  task: Task
  subject: string
  thread: ThreadMessage[]
  /**
   * Free-text steer from the user — what the reply should say ("politely
   * decline, suggest next week"). Empty for summaries: the field is
   * reply-steering and would skew a summary, so the panel never sends it.
   */
  instruction: string
  /** Reply tone; ignored for summaries. */
  tone: Tone
}

export interface Settings {
  mode: Mode
  /** Anthropic API key — used ONLY in cloud mode, stored locally, never sent to us. */
  anthropicKey: string
  /** Cloud model id (Anthropic). */
  cloudModel: string
  /** On-device model id (WebLLM). */
  localModel: string
  /** Ollama server base URL (local). */
  ollamaUrl: string
  /** Ollama model tag, e.g. "llama3.2" or "qwen2.5:7b" (must be pulled locally). */
  ollamaModel: string
  tone: Tone
  /** The user's name — used to sign replies (prevents "[Your Name]" placeholders). */
  userName: string
  /** Optional full signature block appended to drafts (overrides plain name sign-off). */
  signature: string
  /** User has acknowledged what cloud mode means for privacy. */
  cloudDisclosureAccepted: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'auto',
  anthropicKey: '',
  cloudModel: 'claude-sonnet-5',
  // ~2GB download, ~2.9GB VRAM at q4f32 — comfortable on any GPU made in the
  // last few years, and the smallest model that reliably writes a real email
  // rather than one run-on paragraph. The 1B below it is a fallback for weak
  // hardware, not a default: it loops, flattens the layout and drifts on facts.
  // Qwen2.5 over Llama 3.2 at this size for language coverage — the prompt asks
  // the model to match the language of the incoming mail, and Llama 3.2 only
  // officially covers eight. Users with the VRAM can pick 7B/8B in settings.
  localModel: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
  ollamaUrl: 'http://localhost:11434',
  // A non-reasoning instruct model: answers directly and fast (reasoning models
  // like qwen3 either think for a long time or leak reasoning into the draft).
  // qwen2.5:7b fits in ~6GB VRAM and clearly out-drafts the 3B; users on low RAM
  // or no GPU can drop to llama3.2:3b in settings (see the model table there).
  ollamaModel: 'qwen2.5:7b',
  tone: 'professional',
  userName: '',
  signature: '',
  cloudDisclosureAccepted: false,
}
