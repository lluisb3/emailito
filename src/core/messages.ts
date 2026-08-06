// Message protocol between the three extension contexts:
//   content script  <->  background (service worker)  <->  offscreen (WebLLM)
//
// The content script opens a long-lived Port named PORT_NAME to the background
// for each generation, so the background can stream STATUS updates back while
// a large on-device model loads.

import type { DraftRequest, Mode } from './types'
import type { WebGpuFailure } from './webgpu'

export const PORT_NAME = 'emailito'

/**
 * Machine-readable failure reasons the UI can act on (e.g. show the Ollama
 * setup card instead of raw error text). Absent for generic errors.
 */
export type ErrorCode =
  | 'ollama-unreachable' // server down, or blocked by CORS (no OLLAMA_ORIGINS)
  | 'ollama-forbidden' // reachable but refused the extension origin
  | 'ollama-memory' // model too large for available RAM/VRAM
  | 'ollama-notfound' // model tag isn't pulled

/** content -> background (over the Port) */
export interface GenerateMessage {
  type: 'GENERATE'
  /** Overrides the saved mode for this one request (used by the UI toggle). */
  mode?: Mode
  request: DraftRequest
}

/** background -> content (over the Port) */
export type PortResponse =
  | { type: 'STATUS'; text: string; progress?: number }
  | { type: 'CHUNK'; text: string } // incremental delta appended to the draft
  | { type: 'DONE'; text: string; truncated?: boolean } // final, authoritative full text
  | { type: 'ERROR'; message: string; code?: ErrorCode }

// --- background <-> offscreen (runtime messages, correlated by requestId) ---

export interface LocalGenerateMessage {
  type: 'LOCAL_GENERATE'
  requestId: string
  model: string
  system: string
  user: string
}

/** background -> offscreen: cancel the in-flight on-device generation. */
export interface LocalAbortMessage {
  type: 'LOCAL_ABORT'
  requestId: string
}

/**
 * background -> offscreen: pre-flight the browser engine without generating
 * anything. Answered directly with `sendResponse` (a LocalCheckResult) rather
 * than through the requestId relay — nothing is streamed, so there is no
 * timeline to correlate.
 */
export interface LocalCheckMessage {
  type: 'LOCAL_CHECK'
  /** The model the user has selected in settings — possibly not saved yet. */
  model: string
}

/**
 * background -> offscreen: download (if needed) and load the model right now,
 * without generating anything — the browser's answer to `ollama pull`. Progress
 * rides the same LOCAL_STATUS broadcasts a generation uses, tagged with this
 * requestId, so the settings page can listen for its own download directly.
 */
export interface LocalWarmupMessage {
  type: 'LOCAL_WARMUP'
  requestId: string
  model: string
}

/** background -> offscreen: delete a model's cached weights from this browser. */
export interface LocalDeleteMessage {
  type: 'LOCAL_DELETE'
  model: string
}

export type ToOffscreenMessage =
  | LocalGenerateMessage
  | LocalAbortMessage
  | LocalCheckMessage
  | LocalWarmupMessage
  | LocalDeleteMessage

/** options -> background: free the disk space (the Remove button). */
export interface DeleteLocalMessage {
  type: 'DELETE_LOCAL'
  model: string
}

export type LocalDeleteResult =
  | {
      ok: true
      /** Cache entries actually deleted. 0 means there was nothing cached. */
      entriesRemoved: number
      /** Re-checked afterwards: the model no longer reports as cached. */
      verifiedGone: boolean
      /** A draft was mid-flight, so the copy already in VRAM was left alone. */
      keptLoaded: boolean
    }
  | { ok: false; message: string }

/** options -> background: start a warm-up (the Download button). */
export interface WarmupLocalMessage {
  type: 'WARMUP_LOCAL'
  requestId: string
  model: string
}

/** Whether the warm-up reached the offscreen document at all. Progress arrives separately. */
export type WarmupHandoff = { ok: true } | { ok: false; message: string }

/** options -> background: run the browser-engine pre-flight (the Test button). */
export interface CheckLocalMessage {
  type: 'CHECK_LOCAL'
  model: string
}

/** What the pre-flight found. Deliberately data, not prose: the settings page owns the wording. */
export type LocalCheckResult =
  | {
      ok: true
      /** The model that would actually load — the f32 sibling when the adapter has no f16. */
      resolvedModel: string
      /** Adapter supports the `shader-f16` feature the q4f16 builds need. */
      f16: boolean
      /** Human-readable GPU, when the browser discloses one (it may not). */
      adapter?: string
      /** Weights already in this browser's cache. 'unknown' = the cache couldn't be read. */
      cached: boolean | 'unknown'
      /** VRAM the resolved model needs, from WebLLM's own model record. */
      vramMb?: number
      /** Free browser-storage quota, when the browser reports one. */
      storageFreeBytes?: number
    }
  | { ok: false; reason: WebGpuFailure | 'unreachable' }

export type OffscreenMessage =
  | { type: 'LOCAL_STATUS'; requestId: string; text: string; progress?: number }
  | { type: 'LOCAL_CHUNK'; requestId: string; text: string }
  | { type: 'LOCAL_DONE'; requestId: string; text: string; truncated?: boolean }
  | { type: 'LOCAL_ERROR'; requestId: string; message: string }
  /** A warm-up finished: the model is cached and loaded. `model` is the resolved id. */
  | { type: 'LOCAL_READY'; requestId: string; model: string }
