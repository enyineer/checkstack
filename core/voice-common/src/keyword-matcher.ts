import type { CompiledIntent } from "./voice-nodes";

/** Lowercase, strip punctuation and collapse whitespace so phrases compare fairly. */
export function normalizeSpeech({ text }: { text: string }): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}\s']/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

export const MIN_SPEECH_CONFIDENCE = 0.3;

/**
 * Map a transcript to an intent. A phrase matches when it appears in the
 * transcript as whole words; the longest matching phrase wins, and on a tie
 * the earlier rule. Pure: no AI, no I/O. A low-confidence transcript never
 * matches (a mis-heard "no" must not acknowledge a page).
 */
export function matchSpeech({
  text,
  confidence,
  rules,
  minConfidence = MIN_SPEECH_CONFIDENCE,
}: {
  text: string;
  confidence: number;
  rules: readonly CompiledIntent[];
  minConfidence?: number;
}): CompiledIntent | undefined {
  if (confidence < minConfidence) return undefined;
  const heard = ` ${normalizeSpeech({ text })} `;
  if (heard.trim() === "") return undefined;
  let best: { rule: CompiledIntent; length: number } | undefined;
  for (const rule of rules) {
    for (const phrase of rule.phrases) {
      const normalized = normalizeSpeech({ text: phrase });
      if (normalized === "") continue;
      if (
        heard.includes(` ${normalized} `) &&
        (!best || normalized.length > best.length)
      ) {
        best = { rule, length: normalized.length };
      }
    }
  }
  return best?.rule;
}
