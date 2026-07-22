// Message protocol between the three extension contexts:
//   content script  <->  background (service worker)  <->  offscreen (WebLLM)
//
// The content script opens a long-lived Port named PORT_NAME to the background
// for each generation, so the background can stream STATUS updates back while
// a large on-device model loads.

import type { DraftRequest, Mode } from './types'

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

export type ToOffscreenMessage = LocalGenerateMessage | LocalAbortMessage

export type OffscreenMessage =
  | { type: 'LOCAL_STATUS'; requestId: string; text: string; progress?: number }
  | { type: 'LOCAL_CHUNK'; requestId: string; text: string }
  | { type: 'LOCAL_DONE'; requestId: string; text: string; truncated?: boolean }
  | { type: 'LOCAL_ERROR'; requestId: string; message: string }
