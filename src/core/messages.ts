// Message protocol between the three extension contexts:
//   content script  <->  background (service worker)  <->  offscreen (WebLLM)
//
// The content script opens a long-lived Port named PORT_NAME to the background
// for each generation, so the background can stream STATUS updates back while
// a large on-device model loads.

import type { DraftRequest, Mode } from './types'

export const PORT_NAME = 'emailito'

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
  | { type: 'DONE'; text: string } // final, authoritative full text
  | { type: 'ERROR'; message: string }

// --- background <-> offscreen (runtime messages, correlated by requestId) ---

export interface LocalGenerateMessage {
  type: 'LOCAL_GENERATE'
  requestId: string
  model: string
  system: string
  user: string
}

export type OffscreenMessage =
  | { type: 'LOCAL_STATUS'; requestId: string; text: string; progress?: number }
  | { type: 'LOCAL_CHUNK'; requestId: string; text: string }
  | { type: 'LOCAL_DONE'; requestId: string; text: string }
  | { type: 'LOCAL_ERROR'; requestId: string; message: string }
