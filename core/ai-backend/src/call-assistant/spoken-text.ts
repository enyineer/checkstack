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
  return said.length > maxWords ? said.slice(0, maxWords).join(" ") : cleaned;
}

/** The decision a `respond` model turn can end with. */
export type ParsedDecision =
  | { kind: "action"; action: string }
  | { kind: "speak"; text: string }
  | { kind: "none" };

/**
 * The model's final line protocol: `ACTION <name>`, `SAY <text>` or `NONE`.
 * Anything else (prose, a refusal, an injected instruction echoed back) is
 * `none`: the answer is simply not acted on and the step asks again.
 */
export function parseDecision({ text }: { text: string }): ParsedDecision {
  const line = text
    .split("\n")
    .map((candidate) => candidate.trim())
    .findLast((candidate) => candidate !== "");
  if (line === undefined) return { kind: "none" };
  const action = /^ACTION\s+([a-z]+)\s*$/i.exec(line);
  if (action) return { kind: "action", action: action[1]!.toLowerCase() };
  const say = /^SAY\s+(\S[\s\S]*)$/i.exec(line);
  if (say) return { kind: "speak", text: say[1]! };
  return { kind: "none" };
}
