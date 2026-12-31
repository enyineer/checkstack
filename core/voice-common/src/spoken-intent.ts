import type { FLOW_LANGUAGES } from "./call-flow";
import { normalizeSpeech } from "./keyword-matcher";

/**
 * What a person's own words say about ending a call and about taking an alert.
 *
 * Acknowledging silences an escalation, so the rules lean one way: an answer
 * counts only when the words plainly support it, a wrong question back costs one
 * sentence. Every table covers all call languages at once, like `DOUBT_WORDS`,
 * and is keyed by language so that a new one does not compile without its words.
 */

type PerLanguage<T> = Readonly<Record<(typeof FLOW_LANGUAGES)[number], T>>;

const words = (list: string) => new Set(list.split(" "));
const union = (sets: PerLanguage<ReadonlySet<string>>) =>
  new Set(Object.values(sets).flatMap((set) => [...set]));
const matchesAny = (patterns: PerLanguage<RegExp>, value: string) =>
  Object.values(patterns).some((pattern) => pattern.test(value));
/** The same for global patterns: `search` keeps no position between calls. */
const matchesAnyIn = (patterns: PerLanguage<RegExp>, value: string) =>
  Object.values(patterns).some((pattern) => value.search(pattern) !== -1);

/** Sentences and the parts of one, as speech to text punctuates them. */
const clausesOf = (text: string) =>
  text
    .split(/[.,;:!?]+/)
    .map((part) => normalizeSpeech({ text: part }))
    .filter((part) => part !== "")
    .map((part) => part.split(" "));

// ---------------------------------------------------------------------------
// Hanging up
// ---------------------------------------------------------------------------

/** A clause with one of these is about hanging up, not a request to do it. */
const NOT_A_REQUEST = union({
  en: words("not never don't dont won't wont can't cant before why when if"),
  de: words("nicht nie niemals bevor warum wieso wann falls wie"),
});

/** "leg ... auf": the two halves of the German verb, with words in between. */
const PUT = words("leg lege legst legt legen leget");
/** What may follow the closing "auf" of the separable verb. */
const AFTER_AUF = words("bitte jetzt mal doch einfach endlich ja dann wieder schon");
const MAX_WORDS_INSIDE_VERB = 6;

function germanHangUp(clause: readonly string[]): boolean {
  if (clause.includes("auflegen") || clause.includes("aufzulegen")) return true;
  const joined = ` ${clause.join(" ")} `;
  if (
    / (mach (bitte |jetzt |mal )*schluss|beende (sie )?(bitte |jetzt |mal )*(das gespräch|den anruf)|(das gespräch|den anruf) (bitte |jetzt )*beenden) /.test(
      joined,
    )
  )
    return true;
  return clause.some((word, at) => {
    if (!PUT.has(word)) return false;
    const end = clause.indexOf("auf", at + 1);
    return (
      end !== -1 &&
      end - at - 1 <= MAX_WORDS_INSIDE_VERB &&
      clause.slice(end + 1).every((after) => AFTER_AUF.has(after))
    );
  });
}

const BEFORE_HANG_UP = words(
  "please just you can could would will may so ok okay now then go ahead and let's lets i'll ill yeah yes alright whatever to",
);
const AFTER_HANG_UP = words("already now please then the phone call on me mate");
/** The word right before "hang up" that makes it a request whatever came earlier. */
const ASKS_TO = words("please just and now then so");

function englishHangUp(clause: readonly string[]): boolean {
  const joined = clause.join(" ");
  const found = /(?:^| )(hang up|end (?:the|this) call)(?: |$)/.exec(joined);
  if (!found) return false;
  const before = joined.slice(0, found.index).split(" ").filter(Boolean);
  const after = joined
    .slice(found.index + found[0].length)
    .split(" ")
    .filter(Boolean);
  return (
    after.every((word) => AFTER_HANG_UP.has(word)) &&
    (before.every((word) => BEFORE_HANG_UP.has(word)) ||
      ASKS_TO.has(before.at(-1) ?? ""))
  );
}

const GOODBYE = union({
  en: words("bye goodbye"),
  de: words("tschüss tschüs tschau"),
});

/** A clause that is nothing but a goodbye. */
const onlyGoodbye = (clause: readonly string[]) =>
  clause.some(
    (word, at) =>
      GOODBYE.has(word) ||
      (word === "auf" && /^wieder(hören|sehen)$/.test(clause[at + 1] ?? "")),
  ) &&
  clause.every(
    (word) =>
      GOODBYE.has(word) ||
      /^(auf|wiederhören|wiedersehen|ok|okay|good|dann|also|danke|thanks)$/.test(
        word,
      ),
  );

/**
 * True when the person asks the call to end ("leg jetzt bitte auf", "please just
 * hang up"). A negated request ("don't hang up yet") and a mere mention ("der
 * Dienst hängt sich auf") do not count. Hanging up acknowledges nothing.
 */
export function asksToHangUp({ text }: { text: string }): boolean {
  return clausesOf(text).some(
    (clause) =>
      !clause.some((word) => NOT_A_REQUEST.has(word)) &&
      (germanHangUp(clause) || englishHangUp(clause) || onlyGoodbye(clause)),
  );
}

// ---------------------------------------------------------------------------
// Taking the alert
// ---------------------------------------------------------------------------

/** Says nothing against anything, although it holds a negation. */
const IDIOMS: PerLanguage<RegExp> = {
  en: / (no problem|no worries|not a problem) /g,
  de: / (kein problem|kein thema|kein ding|keine sorge) /g,
};

const NEGATIONS = union({
  en: words("no nope nah not never cannot cant dont wont couldnt wouldnt without"),
  de: words(
    "nein nee nö ne nicht nichts nie niemals kein keine keinen keinem keiner keinesfalls ohne",
  ),
});
const negates = (word: string) => NEGATIONS.has(word) || word.endsWith("n't");

/** Indifference, and ways to pass the alert on without a negation word. */
const REFUSALS: PerLanguage<RegExp> = {
  en: / (whatever|who cares|so what|couldn't care less|leave me alone|shut up|screw (it|this|that)|fuck off|forget it|someone else|somebody else|i pass|decline|escalate) /,
  de: / (egal|scheißegal|wurscht|wurst|interessiert mich|lass mich in ruhe|halt die klappe|halt den mund|leck mich|vergiss es|jemand anders|jemand anderes|jemand anderen|ein anderer|ich passe|ablehnen|ablehne|lehne ab|weiterleiten|weiterleite|leite (das |es )?weiter|weitergeben|eskalieren|eskaliere) /,
};

/** Takes it back, sets a condition or puts it off. */
const HEDGES = union({
  en: words("but maybe perhaps if wait actually instead rather later tomorrow"),
  de: words(
    "aber vielleicht eventuell wenn falls warte doch lieber stattdessen später morgen",
  ),
});

const QUESTION_STARTS = union({
  en: words("who what when where why how do does did is are can could should would must"),
  de: words(
    "wer was wann wo wie warum wieso weshalb welche welcher muss soll kann darf",
  ),
});

/** Saying that they take it, in the words people use. */
const COMMITMENTS: PerLanguage<RegExp> = {
  en: / (i'?m on it|i am on it|(i'?m|i am) (already )?(looking (into|at)|working on|handling|taking) (it|this|that)|i will take (it|this|that|care of it|a look)|i'?ll take (it|this|that|care of it|a look|over)|(i'?ll|i will|let me) (look (at|into) (it|this|that)|have a look|take a look|handle (it|this|that)|check (it|this|that|on it))|i'?ve got (it|this)|i have got (it|this)|acknowledged|acknowledge) /g,
  de: / (ich übernehme?|übernehme? ich|ich kümmere? mich( drum| darum| um (das|den alarm|das problem))?|ich (schaue?|gucke?|sehe?)('?s)? (mir )?((das|es|die sache) )?(mir )?(mal )?((gleich|sofort|jetzt) )?an|ich nehme? (das|es|ihn|den alarm)( jetzt| dann)?( an)?|nehme? ich (das|es|ihn|den alarm)( jetzt| dann)? an|ich (mach|mache) das) /g,
};

/** Words that may stand beside a commitment without changing what it means. */
const BESIDE = union({
  en: words(
    "yes yeah yep sure ok okay alright i'll ill i it this that the alert one problem now right away then thanks thank you and so well fine good please",
  ),
  de: words(
    "ja jawohl jo genau alles klar gerne gern okay ok gut also ich das es den die der alarm problem sache dann mal jetzt gleich sofort drum darum mir mich schon danke bitte und natürlich na",
  ),
});

/** What plainly says yes; alone it supports, inside a longer answer it does not. */
const YES = union({
  en: words("yes yeah yep yup sure okay ok correct absolutely"),
  de: words("ja jawohl jo jap joa genau richtig klar gerne gern natürlich unbedingt okay ok"),
});
const BESIDE_YES = union({
  en: words("please thanks it that the alert"),
  de: words("bitte danke das doch mal den alarm es"),
});
const YES_PHRASES: PerLanguage<RegExp> = {
  en: / (do it|do that|go ahead|please do) /g,
  de: / (mach das|mach es|tu das|mach ich) /g,
};

/** Hanging up said along with something else; it is judged apart from the rest. */
const HANG_UP_WORDS: PerLanguage<RegExp> = {
  en: / ((and |then |you can )?(please |just )*(hang up|end (the|this) call)( now| already)?) /g,
  de: / ((und |du kannst |sie können )?(leg|lege|legen sie|auflegen)( jetzt| bitte| einfach| doch| wieder| dann| mal)* auf|(und |du kannst |sie können )?(jetzt |bitte )*auflegen) /g,
};

function without(patterns: PerLanguage<RegExp>, value: string): string {
  let rest = value;
  for (const pattern of Object.values(patterns))
    rest = rest.replaceAll(pattern, " ");
  return rest;
}

/** True when the words say "I take it" ("ich kümmere mich drum", "I'm on it"). */
export function saysTheyTakeIt({ text }: { text: string }): boolean {
  return matchesAnyIn(COMMITMENTS, ` ${normalizeSpeech({ text })} `);
}

const isQuestion = ({ text, first }: { text: string; first: string }) =>
  text.trim().endsWith("?") || QUESTION_STARTS.has(first);

/**
 * True when the words are nothing but a yes: the answer to the one question the
 * call asks before it takes an alert on words that did not plainly say so.
 */
export function isPlainYes({ text }: { text: string }): boolean {
  if (text.trim().endsWith("?")) return false;
  const normal = ` ${normalizeSpeech({ text })} `;
  const rest = without(YES_PHRASES, normal);
  const left = rest.split(" ").filter((word) => word !== "");
  return (
    (rest !== normal || left.some((word) => YES.has(word))) &&
    left.every((word) => YES.has(word) || BESIDE_YES.has(word))
  );
}

/**
 * - `supported`: the words themselves take the alert.
 * - `hang-up`: they ask to end the call.
 * - `refused`: they refuse or do not care. The alert is never taken on them.
 * - `unclear`: neither; ask before taking it.
 */
export type TakingJudgement = "supported" | "hang-up" | "refused" | "unclear";

/**
 * What the words of an answer say about taking the alert. `phrases` are those of
 * the intent that would take it. Whoever chose that intent (the step's phrases
 * or the assistant), the words have to carry it: a commitment or a phrase of the
 * intent with nothing else of weight beside it, or a plain yes.
 */
export function judgeTaking({
  text,
  phrases,
}: {
  text: string;
  phrases: readonly string[];
}): TakingJudgement {
  const normal = ` ${normalizeSpeech({ text })} `;
  const known = phrases
    .map((phrase) => normalizeSpeech({ text: phrase }))
    .filter((phrase) => phrase !== "");
  // A bare "yes" is not a phrase that carries a longer answer.
  const strong = known
    .filter((phrase) => !phrase.split(" ").every((word) => YES.has(word)))
    .toSorted((a, b) => b.length - a.length);

  let plain = without(IDIOMS, normal);
  plain = without(HANG_UP_WORDS, plain);
  let rest = without(COMMITMENTS, plain);
  for (const phrase of strong) rest = rest.replaceAll(` ${phrase} `, " ");
  const committed = rest !== plain;
  const left = rest.split(" ").filter((word) => word !== "");

  const hangUp = asksToHangUp({ text });
  const against = (): TakingJudgement => (hangUp ? "hang-up" : "refused");
  if (matchesAny(REFUSALS, rest)) return against();
  if (left.some((word) => negates(word))) return against();

  const unclear: TakingJudgement = hangUp ? "hang-up" : "unclear";
  const first = normal.trim().split(" ")[0] ?? "";
  if (isQuestion({ text, first })) return unclear;
  if (left.some((word) => HEDGES.has(word))) return unclear;
  if (committed) {
    // Some part of the answer is the commitment and nothing that changes it.
    const clean = text.split(/[.,;:!?]+| und | and /).some((part) => {
      const clause = without(
        HANG_UP_WORDS,
        without(IDIOMS, ` ${normalizeSpeech({ text: part })} `),
      );
      let remaining = without(COMMITMENTS, clause);
      for (const phrase of strong)
        remaining = remaining.replaceAll(` ${phrase} `, " ");
      return (
        remaining !== clause &&
        remaining.split(" ").every((word) => word === "" || BESIDE.has(word))
      );
    });
    if (clean) return "supported";
  }
  const yes =
    known.some((phrase) => plain.includes(` ${phrase} `)) &&
    isPlainYes({ text: plain });
  // "Yes, hang up": the yes may belong to the hanging up, so ask.
  if (yes) return hangUp ? "unclear" : "supported";
  return unclear;
}
