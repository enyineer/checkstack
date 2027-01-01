import { countLabel } from "@checkstack/common";
import { isValidTimeZone } from "../prompt-sections";

/**
 * Times for a phone call. A small model cannot do time zone arithmetic, so it
 * is never asked to: every instant it reads comes with how long ago that was
 * and, when the person's zone is known, their local time. Pure.
 */

/**
 * A full RFC 3339 instant: date, time and an offset, alone or inside a longer
 * text (a title, a result that was cut to a preview). Nothing else is touched.
 */
const INSTANT =
  /(?<![\p{L}\d-])\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})(?![\p{L}\d])/gu;
/** Bounds what one tool result can add to the prompt. */
const MAX_ANNOTATIONS = 100;
const MAX_DEPTH = 12;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const zoneOf = (timeZone: string | undefined) =>
  timeZone !== undefined && isValidTimeZone(timeZone) ? timeZone : undefined;

/** "about 2 hours ago", "in about 5 minutes", "just now". */
function age({ at, now }: { at: Date; now: Date }): string {
  const distance = Math.abs(now.getTime() - at.getTime());
  if (distance < MINUTE) return "just now";
  const minutes = Math.round(distance / MINUTE);
  const hours = Math.round(distance / (60 * MINUTE));
  const span =
    minutes < 60
      ? countLabel({ count: minutes, singular: "minute" })
      : hours < 48
        ? countLabel({ count: hours, singular: "hour" })
        : countLabel({ count: Math.round(distance / DAY), singular: "day" });
  return at.getTime() > now.getTime()
    ? `in about ${span}`
    : `about ${span} ago`;
}

/** The calendar and clock of an instant in a zone. */
function wallClock({ at, timeZone }: { at: Date; timeZone: string }) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  const date = `${parts["day"]} ${parts["month"]} ${parts["year"]}`;
  return {
    time: `${parts["hour"]}:${parts["minute"]}`,
    weekday: parts["weekday"] ?? "",
    dayAndMonth: `${parts["day"]} ${parts["month"]}`,
    year: parts["year"],
    /** Days since the epoch of the local calendar date. */
    dayNumber: Math.round(Date.parse(`${date} 00:00:00 UTC`) / DAY),
  };
}

/** "11:51 today", "23:30 yesterday", "11:00 on Tuesday 29 December". */
function localTime({
  at,
  now,
  timeZone,
}: {
  at: Date;
  now: Date;
  timeZone: string;
}): string {
  const then = wallClock({ at, timeZone });
  const today = wallClock({ at: now, timeZone });
  const days = then.dayNumber - today.dayNumber;
  const day =
    days === 0
      ? "today"
      : days === -1
        ? "yesterday"
        : days === 1
          ? "tomorrow"
          : Math.abs(days) < 7
            ? `on ${then.weekday} ${then.dayAndMonth}`
            : then.year === today.year
              ? `on ${then.dayAndMonth}`
              : `on ${then.dayAndMonth} ${then.year}`;
  return `${then.time} ${day}`;
}

/**
 * A copy of a tool result where every instant says how long ago it was and,
 * with a known zone, the local time.
 */
export function annotateInstants({
  value,
  now,
  timeZone,
}: {
  value: unknown;
  now: Date;
  timeZone?: string;
}): unknown {
  const zone = zoneOf(timeZone);
  let left = MAX_ANNOTATIONS;
  const note = ({ text, at }: { text: string; at: Date }) => {
    if (left === 0 || Number.isNaN(at.getTime())) return text;
    left -= 1;
    const local = zone
      ? `, ${localTime({ at, now, timeZone: zone })} local time`
      : "";
    return `${text} (${age({ at, now })}${local})`;
  };
  const walk = (node: unknown, depth: number): unknown => {
    if (depth > MAX_DEPTH) return node;
    if (typeof node === "string")
      return node.replaceAll(INSTANT, (text) =>
        note({ text, at: new Date(text) }),
      );
    if (node instanceof Date)
      return Number.isNaN(node.getTime())
        ? node
        : note({ text: node.toISOString(), at: node });
    if (Array.isArray(node)) return node.map((item) => walk(item, depth + 1));
    if (typeof node === "object" && node !== null)
      return Object.fromEntries(
        Object.entries(node).map(([key, item]) => [key, walk(item, depth + 1)]),
      );
    return node;
  };
  return walk(value, 0);
}

/** What the model is told about "now" with every request. */
export function currentTimeLine({
  now,
  timeZone,
}: {
  now: Date;
  timeZone?: string;
}): string {
  const utc = `It is now ${now.toISOString().replace(/\.\d{3}Z$/, "Z")} (UTC).`;
  const zone = zoneOf(timeZone);
  if (!zone)
    return `${utc} The time zone of the person on the call is not known. Only when they ask what time it is, give that time and say that it is UTC ("in UTC ist es ..." in German). Otherwise name no clock time and no part of the day; say how long ago instead.`;
  const clock = wallClock({ at: now, timeZone: zone });
  // Noon of the calendar day before, so a clock change cannot skip a day.
  const before = wallClock({
    at: new Date((clock.dayNumber - 1) * DAY + DAY / 2),
    timeZone: "UTC",
  });
  return `${utc} The person on the call is in ${zone}, where it is ${clock.time} on ${clock.weekday} ${clock.dayAndMonth}. Yesterday was ${before.weekday} ${before.dayAndMonth}: what happened before 00:00 is not "today".`;
}

const HOUR_WORD =
  "(?:eins?|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)";
/** Clock times as people say them in English and German. */
const CLOCK_TIMES = [
  /\b\d{1,2}:\d{2}\b/giu,
  /\b\d{1,2}(?::\d{2})? ?(?:Uhr\b|o'clock\b|a\.?m\b|p\.?m\b)/giu,
  /(?<![\p{L}\d:])(?!(?:viel|die|der|welche|welcher) )[\p{L}\d:]+ Uhr\b/giu,
  new RegExp(String.raw`\b${HOUR_WORD} (?:o'clock|a\.?m|p\.?m)\b`, "giu"),
  new RegExp(
    String.raw`\b(?:(?:viertel|quarter|half) (?:vor|nach|to|past)|halb) ${HOUR_WORD}\b`,
    "giu",
  ),
];

/**
 * The first clock time a spoken text names although the person's time zone is
 * not known: the model can only have worked it out itself, in UTC or wrongly.
 * A time that `given` holds (what the call itself says, such as "the backup of
 * 02:00") may be repeated, and one that is said to be UTC is right.
 */
export function findUnfoundedClockTime({
  text,
  given,
}: {
  text: string;
  given: string;
}): string | undefined {
  if (/\bUTC\b/.test(text)) return undefined;
  const known = given.toLowerCase();
  for (const pattern of CLOCK_TIMES)
    for (const [found] of text.matchAll(pattern))
      if (!known.includes(found.toLowerCase())) return found;
  return undefined;
}
