/**
 * THE relative-time formatter: every "x ago" and "in x" of the product.
 *
 * It never counts seconds: under one minute it says "just now", so no page has
 * to re-render each second to stay true. `scripts/ago-formatters.test.ts` fails
 * on a second formatter.
 */

import { type DateInput } from "./date";

/**
 * - `"short"` (default): tables, rows and labels: "5 min ago", "3 h ago",
 *   "2 days ago", "in 5 min".
 * - `"long"`: inside a sentence: "5 minutes ago", "3 hours ago".
 */
export type RelativeTimeStyle = "short" | "long";

export interface FormatRelativeTimeOptions {
  style?: RelativeTimeStyle;
  /** The time to measure from. Defaults to the current time. */
  now?: Date;
}

const UNIT_WORDS = {
  minute: { short: "min", one: "minute", many: "minutes" },
  hour: { short: "h", one: "hour", many: "hours" },
  day: { one: "day", many: "days" },
  month: { one: "month", many: "months" },
  year: { one: "year", many: "years" },
} as const;

type Unit = keyof typeof UNIT_WORDS;

const MINUTE_MS = 60_000;

/** A server clock may run slightly ahead of the browser's. */
const CLOCK_SKEW_MS = 5000;

/** Largest whole unit of a length of at least one minute. */
function largestUnit({
  ms,
  round,
}: {
  ms: number;
  round: (value: number) => number;
}): { amount: number; unit: Unit } {
  const minutes = round(ms / MINUTE_MS);
  if (minutes < 60) return { amount: minutes, unit: "minute" };
  const hours = round(minutes / 60);
  if (hours < 24) return { amount: hours, unit: "hour" };
  const days = round(hours / 24);
  if (days < 30) return { amount: days, unit: "day" };
  if (days < 365) return { amount: Math.min(11, Math.floor(days / 30)), unit: "month" };
  return { amount: Math.floor(days / 365), unit: "year" };
}

function write({
  amount,
  unit,
  style,
}: {
  amount: number;
  unit: Unit;
  style: RelativeTimeStyle;
}): string {
  const words = UNIT_WORDS[unit];
  if (style === "short" && "short" in words) return `${amount} ${words.short}`;
  return `${amount} ${amount === 1 ? words.one : words.many}`;
}

/**
 * How long ago (or how far ahead) a time is: "just now", "5 min ago", "3 h
 * ago", "2 days ago", "in 5 min". Returns an empty string for absent or
 * invalid input. Show the exact time next to it on hover: `DateTimeText` does.
 */
export function formatRelativeTime(
  value: DateInput | null | undefined,
  { style = "short", now = new Date() }: FormatRelativeTimeOptions = {},
): string {
  if (value === null || value === undefined) return "";
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return "";
  const elapsed = now.getTime() - time;
  if (elapsed >= 0) {
    if (elapsed < MINUTE_MS) return "just now";
    return `${write({ ...largestUnit({ ms: elapsed, round: Math.floor }), style })} ago`;
  }
  const ahead = -elapsed;
  if (ahead <= CLOCK_SKEW_MS) return "just now";
  if (ahead < MINUTE_MS) return style === "short" ? "in under 1 min" : "in under a minute";
  return `in ${write({ ...largestUnit({ ms: ahead, round: Math.round }), style })}`;
}
