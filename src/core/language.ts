// Which language a thread is written in — decided in code, not left to the model.
//
// Three prompt formulations were tried on the 3B browser model and all three
// failed, in two opposite ways:
//
//   "Match the language of the thread."          -> ignored; summaries in English
//   "...a German thread gets a German summary,   -> obeyed the EXAMPLE, not the
//    a Spanish thread a Spanish one."               rule: Spanish threads came
//                                                   back in German
//   "Write the summary in the same language as   -> ignored again; back to English
//    the thread. Never translate."
//
// A small model cannot reliably resolve "the language of the thread" as an
// abstraction, but it follows a *named* language perfectly well. So name it —
// and name the right one, which is a detection problem, not a prompting one.
//
// chrome.i18n.detectLanguage is Chrome's own CLD detector: no permission, no
// network request, and nothing added to the package. Replies were already
// getting this right (an email is strong context for its own language), but
// they get the same treatment for consistency.

/**
 * Percentage confidence below which the detection is discarded. Emails mix
 * languages — an English legal footer under a German body — so the dominant
 * language has to be dominant by a clear margin before we hard-code it into
 * the prompt. Below this the prompt falls back to asking the model to match.
 */
const MIN_CONFIDENCE = 60

/** Too short to judge: a two-word reply gives the detector nothing to work with. */
const MIN_CHARS = 40

/**
 * The English name of the thread's language ("German", "Spanish"), or undefined
 * when detection is unavailable, unreliable, or the text is too short. English
 * names because the prompt around it is English — the model is being told which
 * language to write in, in the language it is being instructed in.
 */
export async function detectLanguageName(text: string): Promise<string | undefined> {
  const sample = text.trim().slice(0, 2000)
  if (sample.length < MIN_CHARS) return undefined

  try {
    const result = await chrome.i18n.detectLanguage(sample)
    const top = result?.languages?.[0]
    if (!result?.isReliable || !top || top.percentage < MIN_CONFIDENCE) return undefined

    // 'und' is CLD's "undetermined".
    if (!top.language || top.language === 'und') return undefined

    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(top.language)
    // Intl echoes the input back when it has no name for the code; a prompt
    // saying "Write the reply in de" is worse than no instruction at all.
    return name && name.toLowerCase() !== top.language.toLowerCase() ? name : undefined
  } catch {
    return undefined
  }
}
