import { normalizeSpokenTextDe } from "./german";
import { cardinal, digitWords, MONTHS, ordinal, yearWords } from "./numbers";

/**
 * Text normalization before ANY engine speaks: ISO dates and clock times as
 * words, phone numbers digit by digit, hyphenated words split. It is
 * engine-independent (a text engine like Flite reads "2026-12-18" as badly as
 * a neural model) and deterministic, so the result is part of the audio cache
 * key. Pronunciations of single words are the engine's business, see
 * `PronunciationOverride` in voice-backend-api.
 */

/** 09:05 -> "nine oh five", 14:32 -> "fourteen thirty-two", 14:00 -> "fourteen hundred", 9:00 pm -> "nine o'clock P M". */
export function timeWords({
  hour,
  minute,
  meridiem,
}: {
  hour: number;
  minute: number;
  meridiem?: "a" | "p";
}): string {
  const suffix = meridiem === undefined ? "" : ` ${meridiem.toUpperCase()} M`;
  const hourWords = hour === 0 ? "zero" : cardinal({ n: hour });
  if (minute === 0) {
    if (meridiem !== undefined || (hour >= 1 && hour <= 12))
      return `${hourWords} o'clock${suffix}`;
    if (hour === 0) return "midnight";
    return `${hourWords} hundred`;
  }
  const minuteWords =
    minute < 10 ? `oh ${cardinal({ n: minute })}` : cardinal({ n: minute });
  return `${hourWords} ${minuteWords}${suffix}`;
}

const ISO_DATE =
  /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\d-])/g;

function dateWords({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}): string | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return `${MONTHS[month - 1]} ${ordinal({ n: day })}, ${yearWords({ year })}`;
}

const TIME =
  /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])(?:\s?([ap])\.?m\.?(?![a-z]))?/gi;

/** Digit groups separated by spaces, dots, dashes or parentheses that read as a phone number (7 to 15 digits). */
const PHONE = /(?<![\w.,:/$%+-])(\+?\(?\d[\d ()-]{5,}\d)(?![\w:/%])/g;

function phoneWords({ match }: { match: string }): string | undefined {
  const digits = match.replaceAll(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return undefined;
  // Something shaped like a date (an impossible one that was left alone) is not a phone number.
  if (/^\d{4}-\d{2}-\d{2}$/.test(match.trim())) return undefined;
  // "1 200 300" style quantity or a plain number with no phone separators: leave it.
  if (!/[ ()-]/.test(match)) return undefined;
  const groups = match
    .replace(/^\+/, "")
    .split(/[\s()-]+/)
    .filter((group) => group !== "");
  const spoken = groups
    .map((group) => digitWords({ digits: group }))
    .join(", ");
  return `${match.startsWith("+") ? "plus " : ""}${spoken}`;
}

/** Normalize the text that does not involve pronunciation overrides. */
export function normalizeNumbersAndDates({ text }: { text: string }): string {
  let out = text.normalize("NFKC").replaceAll("&", " and ");
  out = out.replaceAll(
    ISO_DATE,
    (whole, y: string, m: string, d: string, hh?: string, mm?: string) => {
      const date = dateWords({
        year: Number(y),
        month: Number(m),
        day: Number(d),
      });
      if (date === undefined) return whole;
      return hh === undefined || mm === undefined
        ? date
        : `${date}, at ${timeWords({ hour: Number(hh), minute: Number(mm) })}`;
    },
  );
  out = out.replaceAll(
    TIME,
    (_whole, h: string, m: string, meridiem?: string) =>
      timeWords({
        hour: Number(h),
        minute: Number(m),
        ...(meridiem === undefined
          ? {}
          : { meridiem: meridiem.toLowerCase() as "a" | "p" }),
      }),
  );
  out = out.replaceAll(
    PHONE,
    (whole: string) => phoneWords({ match: whole }) ?? whole,
  );
  return out;
}

/** Split "on-call" and "eu_west" into separate words (the G2P glues them). */
export function splitCompounds({ text }: { text: string }): string {
  return text
    .replaceAll(/(?<=[A-Za-z0-9])[-_](?=[A-Za-z])/g, " ")
    .replaceAll(/(?<=[A-Za-z])[-_](?=[0-9])/g, " ");
}

/**
 * Everything the platform normalizes before chunking and synthesis, in the
 * language of the text: German for `de`, English for everything else.
 */
export function normalizeSpokenText({
  text,
  locale = "en",
  keep = [],
}: {
  text: string;
  locale?: string;
  /** Words with a pronunciation of their own: they must reach the voice as written. */
  keep?: readonly string[];
}): string {
  if (locale.toLowerCase().split(/[-_]/)[0] === "de")
    return normalizeSpokenTextDe({ text, keep });
  return splitCompounds({ text: normalizeNumbersAndDates({ text }) });
}
