import type { FLOW_LANGUAGES } from "./call-flow";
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

/**
 * Words that turn a phrase around ("I can't acknowledge this", "ich übernehme
 * das nicht") or take it back ("I'm on it, wait, call someone else"). Those of
 * every language calls are spoken in, because one list for the wrong language
 * would read a refusal as an acknowledgement. A new call language does not
 * compile without its words here.
 */
export const DOUBT_WORDS: Readonly<Record<(typeof FLOW_LANGUAGES)[number], readonly string[]>> = {
  en: [
    "no", "nope", "nah", "not", "never", "cannot", "cant", "dont", "wont",
    "couldnt", "wouldnt", "without", "wait", "actually", "instead", "rather",
  ],
  de: [
    "nein", "nee", "nö", "ne", "nicht", "nichts", "nie", "niemals", "kein",
    "keine", "keinen", "keinem", "keiner", "keinesfalls", "ohne", "doch",
    "lieber", "stattdessen", "warte", "warten", "stopp", "stop",
  ],
};
const DOUBT = new Set(Object.values(DOUBT_WORDS).flat());
const turnsAround = (word: string) => DOUBT.has(word) || word.endsWith("n't");

/** Marks heard words a phrase already accounts for; never part of normalized speech. */
const TAKEN = "|";

/** Two spaces between words, so phrases next to each other are both found. */
const spaced = (value: string) => ` ${value.replaceAll(" ", "  ")} `;

/**
 * Shortest word of a phrase that may also be heard as two or three words.
 * Short words are left alone: "no w" must not become "now".
 */
const MIN_COMPOUND_LENGTH = 8;

/**
 * Join words the engine heard apart when a phrase has them as one long word
 * (German compounds: "weiter leiten" for "weiterleiten"). Only whole heard
 * words are joined, and only into exactly a word of a phrase.
 */
function joinCompounds({
  heard,
  phrases,
}: {
  heard: string;
  phrases: readonly string[];
}): string {
  const compounds = new Set(
    phrases
      .flatMap((phrase) => phrase.split(" "))
      .filter((word) => word.length >= MIN_COMPOUND_LENGTH),
  );
  if (compounds.size === 0) return heard;
  const words = heard.split(" ");
  const joined: string[] = [];
  for (let at = 0; at < words.length; at++) {
    const parts = [3, 2].find(
      (count) =>
        at + count <= words.length &&
        compounds.has(words.slice(at, at + count).join("")),
    );
    if (parts === undefined) {
      joined.push(words[at]!);
    } else {
      joined.push(words.slice(at, at + parts).join(""));
      at += parts - 1;
    }
  }
  return joined.join(" ");
}

/**
 * Map a transcript to an intent. A phrase matches when it appears in the
 * transcript as whole words; a longer phrase takes its words first ("not now"
 * is not also "now"), and the same phrase in two rules belongs to the earlier
 * one. Pure: no AI, no I/O.
 *
 * Nothing is matched when the answer is not clear, because a wrong match can
 * acknowledge an alert nobody takes care of: a low-confidence transcript, one
 * with phrases of two intents ("No, I can't acknowledge this"), and one that
 * negates the phrase or takes it back ("do not acknowledge"). The step then
 * asks again, or the assistant decides.
 *
 * With `maxOtherWords`, an answer that says much more than the phrase is not
 * matched either: what else was said may change its meaning.
 */
export function matchSpeech({
  text,
  confidence,
  rules,
  minConfidence = MIN_SPEECH_CONFIDENCE,
  maxOtherWords,
}: {
  text: string;
  confidence: number;
  rules: readonly CompiledIntent[];
  minConfidence?: number;
  maxOtherWords?: number;
}): CompiledIntent | undefined {
  if (confidence < minConfidence) return undefined;
  const phrases = rules
    .flatMap((rule) =>
      rule.phrases.map((phrase) => ({
        rule,
        phrase: normalizeSpeech({ text: phrase }),
      })),
    )
    .filter(({ phrase }) => phrase !== "")
    .toSorted((a, b) => b.phrase.length - a.phrase.length);
  let heard = spaced(
    joinCompounds({
      heard: normalizeSpeech({ text }),
      phrases: phrases.map(({ phrase }) => phrase),
    }),
  );
  const matched = new Set<CompiledIntent>();
  for (const { rule, phrase } of phrases) {
    const wanted = spaced(phrase);
    if (!heard.includes(wanted)) continue;
    heard = heard.replaceAll(wanted, ` ${TAKEN} `);
    matched.add(rule);
  }
  const [only] = matched;
  if (only === undefined || matched.size > 1) return undefined;
  const others = heard.split(/\s+/).filter((word) => word !== "" && word !== TAKEN);
  if (others.some((word) => turnsAround(word))) return undefined;
  return maxOtherWords !== undefined && others.length > maxOtherWords
    ? undefined
    : only;
}
