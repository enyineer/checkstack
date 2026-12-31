import type { CallNoAnswerReason } from "@checkstack/voice-backend-api";
import { REDACTED, scrubContent } from "../chat/scrub-content";

/**
 * Turns the model's text into something a phone line can read aloud: plain
 * speech with no markup, links, ids or credentials, cut to a word limit.
 * Pure. The voice platform sanitizes again before the text is spoken; this is
 * the assistant's own half, so the engine never RETURNS unspeakable text.
 */

const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** Long hex or digit runs (ids, hashes, timestamps) cannot be said naturally. */
const LONG_TOKEN = /\b(?=[0-9a-f]*\d)[0-9a-f]{12,}\b|\b\d{9,}\b/gi;
const ISO_TIMESTAMP =
  /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?\b/g;

/** The words of `text`, markup and unspeakables removed, at most `maxWords`. */
export function toSpokenText({
  text,
  maxWords,
  locale = "en",
}: {
  text: string;
  maxWords: number;
  /** The language of the call: symbols are read in it. */
  locale?: string;
}): string {
  // A credential-shaped string is replaced by the redaction marker; a spoken
  // text containing it is not worth speaking at all.
  if (scrubContent({ text }).text === REDACTED) return "";
  const words =
    locale.split("-")[0] === "de"
      ? { percent: " Prozent", and: " und " }
      : { percent: " percent", and: " and " };
  const cleaned = text
    .replaceAll(/```[\s\S]*?```/g, " ")
    .replaceAll(/https?:\/\/\S+/gi, " ")
    .replaceAll(ISO_TIMESTAMP, " ")
    .replaceAll(UUID, " ")
    .replaceAll(LONG_TOKEN, " ")
    .replaceAll(/ ?%/g, words.percent)
    .replaceAll("&", words.and)
    .replaceAll(/[`*_#>~|\\[\]{}<>^=+]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replaceAll(/[\u0000-\u001F\u007F]/g, " ")
    .replaceAll(/\s+/g, " ")
    .replaceAll(/ ([.,!?;:])/g, "$1")
    .trim();
  if (cleaned === "") return "";
  const said = cleaned.split(" ");
  if (said.length <= maxWords) return cleaned;
  const cut = said.slice(0, maxWords).join(" ");
  // End on a finished sentence when that keeps most of the answer.
  const end = Math.max(
    ...[". ", "! ", "? "].map((mark) => cut.lastIndexOf(mark)),
  );
  return end > cut.length / 2 ? cut.slice(0, end + 1) : cut;
}

/** What a model wraps around its reply that is never part of it. */
function withoutWrapping(text: string): string {
  return text
    .replaceAll(/<think>[\s\S]*?<\/think>/gi, " ")
    .replaceAll(/^[ \t]*```[a-z]*[ \t]*$/gim, "");
}

/** Lines that make a text a written report: a heading or a list. */
const REPORT_LINE = /^\s*(?:#{1,6}\s|[-*\u2022]\s|\d+[.)]\s)/;

/**
 * True when a text meant to be spoken as written is a report instead (headings,
 * lists, "Current state:"), which a model writes when it narrates its search.
 * Such a text is not spoken: the call says the flow author's fallback.
 */
export function isWrittenReport({ text }: { text: string }): boolean {
  const lines = withoutWrapping(text)
    .split("\n")
    .filter((line) => line.trim() !== "");
  return lines.some(
    (line, index) =>
      REPORT_LINE.test(line) ||
      (index < lines.length - 1 && line.trimEnd().endsWith(":")),
  );
}

/** The decision a `respond` model turn can end with, and why it is none. */
export type ParsedDecision =
  | { kind: "action"; action: string }
  | { kind: "speak"; text: string }
  | { kind: "none"; reason: CallNoAnswerReason };

const none = (reason: CallNoAnswerReason): ParsedDecision => ({
  kind: "none",
  reason,
});

/** Tool-call markup or data a weak model may answer with instead of words. */
const NOT_WORDS = /^\s*[[{]|<\|?tool[_\u2581 ]?call/i;
/**
 * A claim to have changed something: the assistant cannot, so it is never
 * spoken. One pattern per way of saying it, in every language a call can have.
 */
const DONE_DE =
  "(?:bestätigt|quittiert|eskaliert|weitergeleitet|gelöst|behoben|abgelehnt|neu ?gestartet|geschlossen|beendet|erledigt)";
/** The words between a German subject and its verb, within one clause. */
const SAME_CLAUSE = "[^.!?:;,]*?";
const CLAIMS_A_CHANGE: readonly RegExp[] = [
  /\bI(?:'ve| have|'ll| will)?(?: now| just)? (?:acknowledged?|escalated?|resolved?|declined?|restarted?|closed?)\b/i,
  // "Ich habe die Meldung bestätigt", "Den Alarm habe ich quittiert".
  new RegExp(
    String.raw`(?<!\p{L})(?:ich habe?|habe ich)(?!\p{L})${SAME_CLAUSE}(?<!\p{L})${DONE_DE}(?!\p{L})`,
    "iu",
  ),
  // "Ich werde das eskalieren".
  new RegExp(
    String.raw`(?<!\p{L})(?:ich werde|werde ich)(?!\p{L})${SAME_CLAUSE}(?<!\p{L})(?:bestätigen|quittieren|eskalieren|weiterleiten|lösen|beheben|ablehnen|neu ?starten|schließen|beenden|erledigen)(?!\p{L})`,
    "iu",
  ),
  // "Ich bestätige die Meldung", "Ich leite den Alarm weiter".
  /(?<!\p{L})ich (?:bestätige|quittiere|eskaliere) (?:nun |jetzt )?(?:die|den|das|ihn|es|sie)(?!\p{L})/iu,
  /(?<!\p{L})ich (?:leite [^.!?:;,]*?weiter|starte [^.!?:;,]*?neu|lehne [^.!?:;,]*?ab)(?!\p{L})/iu,
];

/** The first part of `text` one of the patterns matches. */
function firstMatch({
  text,
  patterns,
}: {
  text: string;
  patterns: readonly RegExp[];
}): string | undefined {
  for (const pattern of patterns) {
    const found = pattern.exec(text)?.[0];
    if (found !== undefined) return found.trim();
  }
  return undefined;
}

/** The words that claim a change, when a text does. */
export const findClaim = (text: string) =>
  firstMatch({ text, patterns: CLAIMS_A_CHANGE });

/** A model declining the request altogether, from the first word on. */
const REFUSALS: readonly RegExp[] = [
  /^(?:I(?:'m| am) sorry,? (?:but )?)?I (?:cannot|can't|can not|am unable to|will not|won't) (?:help|assist|comply)\b/i,
  /^(?:(?:es )?tut mir leid[,.] (?:aber )?|entschuldigung[,.] (?:aber )?|leider )?(?:ich (?:kann|darf|werde)|kann ich) [^.!?]*?(?<!\p{L})nicht (?:helfen|weiterhelfen|unterstützen|nachkommen)(?!\p{L})/iu,
];

type Line =
  | { kind: "action"; action: string }
  | { kind: "say"; rest: string }
  | { kind: "none" }
  | { kind: "prose"; text: string };

const TRAILING_MARKS = "\"'*_`\u201D";

function withoutTrailingMarks({ text }: { text: string }): string {
  let end = text.length;
  while (end > 0 && TRAILING_MARKS.includes(text[end - 1]!)) end -= 1;
  return text.slice(0, end);
}

/** One line of a reply without list, quote and emphasis marks. */
function readLine(raw: string): Line {
  const text = withoutTrailingMarks({
    text: raw
      .trim()
      .replace(/^(?:>|[-*\u2022]|#{1,6}|\d+[.)])\s+/, "")
      .replace(/^["'*_`\u201C]+/, ""),
  }).trim();
  const bare = text.replaceAll(/["'*_`]/g, "");
  const action =
    /^ACTION(?:\s*:\s*|\s+)([a-z0-9][a-z0-9-]*)(?:\s*[.!])?$/i.exec(bare);
  if (action) return { kind: "action", action: action[1]!.toLowerCase() };
  if (/^none[.!]?$/i.test(bare) || /^NONE\b/.test(bare))
    return { kind: "none" };
  // "SAY x" as asked, or "say: x"; a sentence that starts with "Say" is prose.
  const say = /^(?:SAY\b|[Ss]ay\s*:)/.exec(text);
  if (say) {
    const rest = text.slice(say[0].length).replace(/^[\s*:]+/, "");
    return { kind: "say", rest: rest.replace(/^["\u201C]+/, "") };
  }
  return { kind: "prose", text };
}

/**
 * A text the assistant may say: no claim to have changed something and no
 * flat refusal. Everything spoken passes here, however the model handed it over.
 */
export function checkSpeech({ text }: { text: string }): ParsedDecision {
  if (text.trim() === "") return none("empty");
  if (findClaim(text) !== undefined) return none("claimed-change");
  if (REFUSALS.some((refusal) => refusal.test(text))) return none("refused");
  return { kind: "speak", text: text.trim() };
}

/** Phrases that only occur when a model talks ABOUT the call instead of on it. */
const NARRATION: readonly RegExp[] = [
  /\bthe caller\b/i,
  /\bcall[ ._-]data\b/i,
  /\bthe (?:person|user) (?:asks?|asked|says?|said|wants?|is asking)\b/i,
  /\blet me (?:think|see|check|figure)\b/i,
  /\bI (?:need|have|should|must) to (?:answer|respond|reply|say|write|figure)\b/i,
  /\bat most \d+ words\b/i,
  /\bgive_answer\b/,
];

/** Wider, for plain prose a model wrote instead of handing over an answer. */
const NARRATION_IN_PROSE: readonly RegExp[] = [
  ...NARRATION,
  /\bthe (?:person|user)\b/i,
  /\bI (?:need|should|must) to\b/i,
  /\bI (?:should|must)\b/i,
];

/** True when a text is a model's thinking about the call, never to be read out. */
export function isNarration({
  text,
  prose = false,
}: {
  text: string;
  /** Plain prose is held to the wider list. */
  prose?: boolean;
}): boolean {
  return findNarration({ text, prose }) !== undefined;
}

/** The words that show a text talks about the call, when it does. */
export function findNarration({
  text,
  prose = false,
}: {
  text: string;
  prose?: boolean;
}): string | undefined {
  return firstMatch({
    text,
    patterns: prose ? NARRATION_IN_PROSE : NARRATION,
  });
}

/** The words of a flat refusal, when a text is one. */
export const findRefusal = (text: string) =>
  firstMatch({ text: text.trim(), patterns: REFUSALS });

/** True when a reply is tool-call markup or data instead of words. */
export const isMarkup = (text: string) =>
  NOT_WORDS.test(withoutWrapping(text).trim());

/** True when plain prose mentions the answer protocol inside it. */
export const mentionsProtocol = (text: string) => /\b(?:ACTION|NONE)\b/.test(text);

function spoken(parts: string[]): ParsedDecision {
  const lines = parts.filter((part) => part !== "");
  // A heading introduces; it is not part of the answer.
  const text = lines
    .filter((line, index) => index === lines.length - 1 || !line.endsWith(":"))
    .join(" ")
    .trim();
  return checkSpeech({ text });
}

/**
 * Reads what a model wrote as TEXT: the fallback for a model that did not call
 * the answer tool. `protocol` says whether the text used the strict form
 * (`ACTION <name>`, `SAY <words>` or `NONE`); anything else is prose:
 *
 * - an ACTION counts only in exactly that form, on the first or last line, and
 *   the platform only takes it when the step offers it;
 * - ordinary prose may only ever be SPOKEN, never an action;
 * - `NONE`, tool-call markup, a claim to have changed something and a reply
 *   that mentions the protocol inside its prose are no answer.
 */
export function readReply({
  text,
}: {
  text: string;
}): { decision: ParsedDecision; protocol: boolean } {
  const reply = withoutWrapping(text).trim();
  const prosaic = (decision: ParsedDecision) => ({ decision, protocol: false });
  const strict = (decision: ParsedDecision) => ({ decision, protocol: true });
  if (reply === "") return prosaic(none("empty"));
  if (NOT_WORDS.test(reply)) return prosaic(none("unusable"));
  const lines = reply
    .split("\n")
    .map((raw) => readLine(raw))
    .filter((line) => !(line.kind === "prose" && line.text === ""));
  const first = lines[0];
  const last = lines.at(-1);
  if (!first || !last) return prosaic(none("empty"));
  if (first.kind === "none" || last.kind === "none")
    return strict(none("not-understood"));

  const actions = new Set(
    lines.flatMap((line) => (line.kind === "action" ? [line.action] : [])),
  );
  const sayAt = lines.findIndex((line) => line.kind === "say");
  if (actions.size > 0) {
    // Only as the last line: whatever follows an action may take it back.
    if (last.kind === "action" && actions.size === 1)
      return strict({ kind: "action", action: last.action });
    if (sayAt === -1) return prosaic(none("unusable"));
  }

  if (sayAt !== -1) {
    const parts: string[] = [];
    for (const [index, line] of lines.slice(sayAt).entries()) {
      if (index === 0 && line.kind === "say") parts.push(line.rest);
      else if (line.kind === "prose") parts.push(line.text);
      else break;
    }
    return strict(spoken(parts));
  }

  const prose = lines.flatMap((line) =>
    line.kind === "prose" ? [line.text] : [],
  );
  if (prose.some((line) => /\b(?:ACTION|NONE)\b/.test(line)))
    return prosaic(none("unusable"));
  const answer = prose.join(" ").trim();
  // One bare word is a botched decision, and a refusal answers nothing.
  if (REFUSALS.some((refusal) => refusal.test(answer)))
    return prosaic(none("refused"));
  if (!answer.includes(" ")) return prosaic(none("unusable"));
  return prosaic(spoken(prose));
}

/** What `readReply` decided. */
export function parseDecision({ text }: { text: string }): ParsedDecision {
  return readReply({ text }).decision;
}
