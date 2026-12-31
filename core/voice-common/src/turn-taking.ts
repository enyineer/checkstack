/**
 * The rules of a spoken turn: whether the caller has finished, whether what was
 * heard is the caller at all, and how much of an interrupted answer they heard.
 * Pure; the providers that play audio themselves apply them.
 */
import { normalizeSpeech } from "./keyword-matcher";

/** A caller who goes on is joined to the same turn at most this often. */
export const MAX_TURN_JOINS = 3;
/** Voice this long while an answer is worked out pauses the call (a cough is shorter). */
export const HOLD_AFTER_VOICE_MS = 250;
/** Voice this long while the call talks stops it (research: 0.4-0.5 s). */
export const BARGE_IN_VOICE_MS = 450;
/** A phone line's echo starts at most this long after the call stopped talking. */
export const ECHO_TAIL_MS = 500;
/** The quiet that ends an answer whose last words leave the sentence open. */
export const UNFINISHED_HANGOVER_MS = 1500;
/** An action is carried out once the caller has been quiet this long. */
export const ACTION_QUIET_MS = 1500;
/** After this many false interruptions, voice no longer stops the call's talking. */
export const MAX_FALSE_INTERRUPTIONS = 2;
/**
 * From the end of the caller's first words, a turn is held open, joined and
 * asked again for at most this long. Whatever is heard after that, the best
 * text so far is answered.
 */
export const TURN_LIMIT_MS = 6000;
/** Longest recording of what a caller adds while the answer is worked out. */
export const CONTINUATION_MAX_MS = 5000;

/** From this share of the call's own words on, what was heard is its echo. */
const ECHO_SHARE = 0.6;

interface Words {
  backchannels: ReadonlySet<string>;
  open: ReadonlySet<string>;
}

const words = (list: string) => new Set(list.split(" "));

const ENGLISH: Words = {
  backchannels: words(
    "mhm mm mmm hm hmm uh huh um er ah oh ok okay yeah yes yep right sure so well",
  ),
  open: words(
    "and or but because so if when that which while the a an my your of to in on at for with from about um uh er like",
  ),
};

const GERMAN: Words = {
  backchannels: words(
    "mhm mm mmm hm hmm äh ähm eh ah oh aha okay ok ja jaja jo genau so gut achso",
  ),
  open: words(
    "und oder aber weil denn dass wenn ob als wie der die das den dem des ein eine einen einem einer mein meine ihr ihre von zu in im an am auf für mit bei aus über nach äh ähm also",
  ),
};

function wordsOf({ locale }: { locale: string }): Words {
  return locale.toLowerCase().startsWith("de") ? GERMAN : ENGLISH;
}

const tokens = (text: string) =>
  normalizeSpeech({ text }).split(" ").filter(Boolean);

/** Only sounds a listener makes ("mhm", "okay"): the caller is not taking over. */
export function isBackchannel({
  text,
  locale,
}: {
  text: string;
  locale: string;
}): boolean {
  const heard = tokens(text);
  const known = wordsOf({ locale }).backchannels;
  return heard.length > 0 && heard.every((word) => known.has(word));
}

/** The words so far end in the middle of a sentence ("... and", "... the"). */
export function endsUnfinished({
  text,
  locale,
}: {
  text: string;
  locale: string;
}): boolean {
  // A closed sentence is closed, whatever its last word is.
  if (/[.!?]\s*$/u.test(text)) return false;
  const last = tokens(text).at(-1);
  return last !== undefined && wordsOf({ locale }).open.has(last);
}

/** Near enough to be the same word through a bad line ("kümmern", "kümmert"). */
function sameWord({ a, b }: { a: string; b: string }): boolean {
  if (a === b) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 4 || Math.abs(a.length - b.length) > 2) return false;
  let prefix = 0;
  while (prefix < shorter && a[prefix] === b[prefix]) prefix++;
  return prefix >= shorter - 1;
}

const holds = (text: readonly string[], phrase: string) =>
  ` ${text.join(" ")} `.includes(` ${normalizeSpeech({ text: phrase })} `);

export type HeardKind =
  /** Nothing was recognized: a cough, line noise. */
  | "nothing"
  /** The call's own words came back. */
  | "echo"
  /** A listening sound, not a turn of its own. */
  | "backchannel"
  /** The caller said something. */
  | "speech";

/**
 * What an utterance heard while (or right after) the call talked, or while it
 * works out an answer, is. `spoken` is what the call said lately. The echo
 * check comes first: a phrase of the step must never count when the call may
 * have said it itself.
 */
export function judgeHeard({
  heard,
  spoken,
  phrases,
  locale,
  yesNoAsked = false,
}: {
  heard: string;
  spoken: readonly string[];
  /** The phrases of the listening step. */
  phrases: readonly string[];
  locale: string;
  /** The call just asked a question a plain yes or no answers. */
  yesNoAsked?: boolean;
}): HeardKind {
  const said = tokens(heard);
  if (said.length === 0) return "nothing";
  const own = [...new Set(spoken.flatMap((text) => tokens(text)))];
  const isOwn = (word: string) =>
    own.some((other) => sameWord({ a: word, b: other }));
  const rest = said.filter((word) => !isOwn(word));
  if ((said.length - rest.length) / said.length >= ECHO_SHARE) return "echo";
  const matched = phrases.filter((phrase) => holds(said, phrase));
  // A phrase that is only there with the call's own words is not the caller's.
  if (matched.length > 0) {
    return matched.some((phrase) => holds(rest, phrase)) ? "speech" : "echo";
  }
  if (isBackchannel({ text: heard, locale })) {
    const answers = yesNoAsked && said.some((word) => /^(?:ja|yes|yeah)$/u.test(word));
    return answers ? "speech" : "backchannel";
  }
  return "speech";
}

/**
 * The part of a sentence the caller heard when it was cut off after `fraction`
 * of its audio: up to the last whole sentence, else the last whole word.
 */
export function heardText({
  text,
  fraction,
}: {
  text: string;
  fraction: number;
}): string {
  if (fraction >= 1) return text;
  const cut = text.slice(0, Math.max(0, Math.floor(text.length * fraction)));
  const sentence = /^.*[.!?](?=\s|$)/su.exec(cut)?.[0];
  if (sentence !== undefined) return sentence;
  const atWordEnd = /\s/u.test(text.charAt(cut.length));
  return (atWordEnd ? cut : cut.slice(0, cut.lastIndexOf(" ") + 1)).trim();
}
