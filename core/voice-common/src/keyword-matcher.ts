import type { CompiledIntent } from "./voice-nodes";

/** Lowercase, strip punctuation and collapse whitespace so phrases compare fairly. */
export function normalizeSpeech({ text }: { text: string }): string {
  return text
    .toLowerCase()
    // Speech engines write "can't" with either apostrophe.
    .replaceAll("\u2019", "'")
    .replaceAll(/[^\p{L}\p{N}\s']/gu, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
}

export const MIN_SPEECH_CONFIDENCE = 0.3;

/** Words that turn a phrase around ("I can't acknowledge this"). */
const NEGATION =
  /^(?:no|nope|nah|not|never|cannot|cant|dont|wont|couldnt|wouldnt|without|.+n't)$/u;

/** Marks heard words a phrase already accounts for; never part of normalized speech. */
const TAKEN = "|";

/** Two spaces between words, so phrases next to each other are both found. */
const spaced = (value: string) => ` ${value.replaceAll(" ", "  ")} `;

/**
 * Map a transcript to an intent. A phrase matches when it appears in the
 * transcript as whole words; a longer phrase takes its words first ("not now"
 * is not also "now"), and the same phrase in two rules belongs to the earlier
 * one. Pure: no AI, no I/O.
 *
 * Nothing is matched when the answer is not clear, because a wrong match can
 * acknowledge an alert nobody takes care of: a low-confidence transcript, one
 * with phrases of two intents ("No, I can't acknowledge this"), and one that
 * negates the phrase ("do not acknowledge"). The step then asks again, or the
 * assistant decides.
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
  let heard = spaced(normalizeSpeech({ text }));
  const phrases = rules
    .flatMap((rule) =>
      rule.phrases.map((phrase) => ({
        rule,
        phrase: normalizeSpeech({ text: phrase }),
      })),
    )
    .filter(({ phrase }) => phrase !== "")
    .toSorted((a, b) => b.phrase.length - a.phrase.length);
  const matched = new Set<CompiledIntent>();
  for (const { rule, phrase } of phrases) {
    const wanted = spaced(phrase);
    if (!heard.includes(wanted)) continue;
    heard = heard.replaceAll(wanted, ` ${TAKEN} `);
    matched.add(rule);
  }
  const [only] = matched;
  if (only === undefined || matched.size > 1) return undefined;
  const negated = heard.split(/\s+/).some((word) => NEGATION.test(word));
  return negated ? undefined : only;
}
