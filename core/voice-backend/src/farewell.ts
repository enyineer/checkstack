import {
  asksToHangUp,
  matchSpeech,
  normalizeSpeech,
  saysTheyTakeIt,
} from "@checkstack/voice-common";
import type { CompiledIntent } from "@checkstack/voice-common";

/**
 * Ending a call in words. Hanging up acknowledges nothing, so these rules only
 * decide whether the call is over, never anything about the alert. They cover
 * every call language at once, like `DOUBT_WORDS`.
 */

/** What plainly takes leave: handled without asking the assistant. */
const GOODBYE_PHRASES = [
  "goodbye",
  "good bye",
  "bye",
  "bye bye",
  "tschüss",
  "tschüs",
  "auf wiederhören",
  "auf wiedersehen",
];

/** Most words beside a goodbye phrase for it to count without the assistant. */
const MAX_WORDS_BESIDE_GOODBYE = 3;

/** True when the words hold a phrase of the step's own answers, as whole words. */
function saysAnAnswer({
  text,
  rules,
}: {
  text: string;
  rules: readonly CompiledIntent[];
}): boolean {
  const heard = ` ${normalizeSpeech({ text })} `;
  return rules.some((rule) =>
    rule.phrases.some((phrase) => {
      const wanted = normalizeSpeech({ text: phrase });
      return wanted !== "" && heard.includes(` ${wanted} `);
    }),
  );
}

/**
 * True when the words ask to hang up, in whatever wording, or are nothing but a
 * goodbye. A negated request ("leg nicht auf") does not count, and neither does
 * one said together with one of the step's own answers ("yes, bye"): those
 * decide about the alert, so they go the normal way.
 */
export function isPlainGoodbye({
  text,
  rules,
}: {
  text: string;
  rules: readonly CompiledIntent[];
}): boolean {
  if (saysAnAnswer({ text, rules }) || saysTheyTakeIt({ text })) return false;
  if (asksToHangUp({ text })) return true;
  const goodbye: CompiledIntent = {
    id: "goodbye",
    label: "Goodbye",
    phrases: GOODBYE_PHRASES,
  };
  const matched = matchSpeech({
    text,
    confidence: 1,
    rules: [goodbye],
    maxOtherWords: MAX_WORDS_BESIDE_GOODBYE,
  });
  return matched === goodbye;
}

/** What shows that the person is done, for a goodbye the assistant only spoke. */
const DONE_PHRASES = [
  ...GOODBYE_PHRASES,
  "ciao",
  "tschau",
  "bis dann",
  "bis später",
  "das wars",
  "das war's",
  "das war es",
  "das reicht",
  "nichts mehr",
  "ich bin fertig",
  "that's all",
  "thats all",
  "that is all",
  "that's it",
  "nothing else",
  "i'm done",
  "im done",
  "end the call",
];

const NEGATIONS = new Set([
  "not",
  "never",
  "don't",
  "dont",
  "can't",
  "cant",
  "nicht",
  "nie",
  "kein",
  "keine",
]);

/**
 * True when the person asked to end the call or said they are done. Read clause
 * by clause, so "no, I won't. Please hang up" asks for it and "don't hang up
 * yet" does not.
 */
export function asksToEnd({ text }: { text: string }): boolean {
  if (asksToHangUp({ text })) return true;
  return text.split(/[.,;:!?]+/).some((part) => {
    const clause = ` ${normalizeSpeech({ text: part })} `;
    return DONE_PHRASES.some((phrase) => {
      const wanted = ` ${normalizeSpeech({ text: phrase })} `;
      if (!clause.includes(wanted)) return false;
      return !clause
        .replace(wanted, " ")
        .split(" ")
        .some((word) => NEGATIONS.has(word));
    });
  });
}

/** A sentence that takes leave or announces that the call ends. */
const FAREWELL =
  /(?:\b(?:goodbye|good bye|bye|auf wiederhören|auf wiedersehen|tschüss|tschüs|bis dann|i(?:'ll| will| am going to|'m going to) (?:hang up|end the call)|ich lege (?:jetzt |dann )?auf|(?:beende ich|ich beende) (?:jetzt |dann )?(?:das gespräch|den anruf))(?![\p{L}]))/iu;

const sentences = (text: string) =>
  text
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

/** The sentences of a text that are not a farewell. A question never is one. */
export function withoutFarewell({ text }: { text: string }): {
  farewell: boolean;
  rest: string;
} {
  const all = sentences(text);
  const rest = all.filter(
    (sentence) => sentence.endsWith("?") || !FAREWELL.test(sentence),
  );
  return { farewell: rest.length < all.length, rest: rest.join(" ") };
}
