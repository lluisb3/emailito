// Builds the prompt from the thread. This is the one place tone/instruction/
// signature rules live, shared by both the local and cloud engines.

import type { DraftRequest } from './types'

const TONE_GUIDE: Record<string, string> = {
  professional: 'professional and clear',
  friendly: 'friendly and approachable, but still professional',
  concise: 'as concise as possible while staying polite',
  warm: 'warm and personable',
  formal: 'formal and respectful',
  direct: 'direct and to the point, no filler',
}

export function buildSystemPrompt(signature: string): string {
  const sig = signature.trim()
  return [
    'You are emailito, an assistant that drafts email replies on the user\'s behalf.',
    'Write only the reply body — no subject line, no "Here is your draft" preamble, no explanations.',
    'Match the language of the incoming email. Keep it natural and human.',
    'Do not invent facts, commitments, dates, or names that are not supported by the thread or the user\'s instruction.',
    sig
      ? `End the email with exactly this signature:\n${sig}`
      : 'Do not add a signature or a placeholder like "[Your Name]".',
  ].join('\n')
}

export function buildUserPrompt(req: DraftRequest): string {
  const tone = TONE_GUIDE[req.tone] ?? TONE_GUIDE.professional
  const threadText = req.thread
    .map((m) => (m.from ? `From: ${m.from}\n${m.text}` : m.text))
    .join('\n\n---\n\n')

  const instruction = req.instruction.trim()
  return [
    `Subject: ${req.subject || '(no subject)'}`,
    '',
    'Email thread (most recent last):',
    '"""',
    threadText,
    '"""',
    '',
    instruction
      ? `The user wants the reply to: ${instruction}`
      : 'Write an appropriate reply.',
    `Tone: ${tone}.`,
    '',
    'Write the reply now.',
  ].join('\n')
}
