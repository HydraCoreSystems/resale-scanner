export const WORDS_MIN = 3;
export const WORDS_MAX = 120;

/** Null when the words are fine, otherwise the plain message to show. */
export function wordsProblem(text: string): string | null {
  const t = text.trim();
  if (t.length < WORDS_MIN) return `Type at least ${WORDS_MIN} characters, for example the brand and model.`;
  if (t.length > WORDS_MAX) return `That is ${t.length} characters. Keep it to ${WORDS_MAX} or fewer.`;
  return null;
}

export const wordsCount = (text: string) => `${text.trim().length} of ${WORDS_MAX}`;
