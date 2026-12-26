import { pluginError } from "./plugin-errors";
import { z } from "zod";

/**
 * Duration vocabulary shared by the field system (`field.duration`), the
 * `DurationInput` in `@checkstack/ui` and every backend that validates a stored
 * duration. A duration is always EDITED as one value, but it is STORED the way
 * the owning schema already stores it, so no stored row ever needs a migration:
 *
 * - as a NUMBER in one unit (`timeoutMs`, `intervalSeconds`, `windowDays`, ...),
 * - or as a single-unit OBJECT (`{ seconds: 30 }`, `{ minutes: 5 }`,
 *   `{ hours: 1 }`), the form automation `for:` dwells use.
 */

/** The units a duration NUMBER can be stored in. */
export const DURATION_STORAGE_UNITS = ["ms", "s", "min", "h", "d"] as const;
export type DurationStorageUnit = (typeof DURATION_STORAGE_UNITS)[number];

/** How a duration field stores its value: a number in a unit, or the object form. */
export type DurationStorage = DurationStorageUnit | "object";

/** Milliseconds in one of each storage unit. */
export const DURATION_UNIT_MS: Readonly<Record<DurationStorageUnit, number>> = {
  ms: 1,
  s: 1000,
  min: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/** Singular and plural unit names people read. */
export const DURATION_UNIT_LABELS: Readonly<
  Record<DurationStorageUnit, { one: string; many: string; short: string }>
> = {
  ms: { one: "millisecond", many: "milliseconds", short: "ms" },
  s: { one: "second", many: "seconds", short: "s" },
  min: { one: "minute", many: "minutes", short: "min" },
  h: { one: "hour", many: "hours", short: "h" },
  d: { one: "day", many: "days", short: "d" },
};

/** The single-unit object form (`{ seconds }`, `{ minutes }` or `{ hours }`). */
export const DurationObjectSchema = z.union([
  z.object({ seconds: z.number().int().nonnegative() }).strict(),
  z.object({ minutes: z.number().int().nonnegative() }).strict(),
  z.object({ hours: z.number().int().nonnegative() }).strict(),
]);
export type DurationObject = z.infer<typeof DurationObjectSchema>;

/**
 * A duration written for people and schemas: a number followed by a unit,
 * e.g. `"500ms"`, `"30s"`, `"5m"` (or `"5min"`), `"1h"`, `"7d"`. Used for
 * presets, minimums and maximums of `field.duration`.
 */
export type DurationLiteral = `${number}${"ms" | "s" | "m" | "min" | "h" | "d"}`;

const LITERAL_PATTERN = /^(\d+(?:\.\d+)?)\s*(ms|s|m|min|h|d)$/;
const LITERAL_UNIT: Record<string, DurationStorageUnit> = {
  ms: "ms",
  s: "s",
  m: "min",
  min: "min",
  h: "h",
  d: "d",
};

/**
 * Parse a {@link DurationLiteral} to milliseconds. Returns `undefined` for a
 * string that is not a duration literal (never throws), so callers decide how
 * to report it.
 */
export function parseDurationLiteral(literal: string): number | undefined {
  const match = LITERAL_PATTERN.exec(literal.trim());
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = LITERAL_UNIT[match[2]];
  if (!Number.isFinite(amount) || unit === undefined) return undefined;
  return amount * DURATION_UNIT_MS[unit];
}

/** Like {@link parseDurationLiteral}, but throws for an invalid literal (schema authoring). */
export function requireDurationLiteral(literal: string): number {
  const ms = parseDurationLiteral(literal);
  if (ms === undefined) {
    throw pluginError({ code: "CSP311", message: `"${literal}" is not a duration. Write a number and a unit, e.g. "30s", "5m", "1h" or "7d".` });
  }
  return ms;
}

/**
 * The largest unit that expresses `ms` as a whole number, for showing a stored
 * value in the unit people expect (`90000` ms -> 90 s, `3600000` -> 1 h).
 * Never picks a unit smaller than `smallest`.
 */
export function bestDurationUnit({
  ms,
  smallest = "ms",
}: {
  ms: number;
  smallest?: DurationStorageUnit;
}): DurationStorageUnit {
  const floor = DURATION_STORAGE_UNITS.indexOf(smallest);
  for (let index = DURATION_STORAGE_UNITS.length - 1; index > floor; index--) {
    const unit = DURATION_STORAGE_UNITS[index];
    if (ms !== 0 && ms % DURATION_UNIT_MS[unit] === 0) return unit;
  }
  return smallest;
}

/**
 * How {@link formatDuration} writes a duration:
 *
 * - `"words"` (default): prose for sentences, hints and AI summaries:
 *   `"1 min 30 s"`, `"1 hour"`, `"5 minutes"`.
 * - `"compact"`: tables, badges and chips: `"1 min 30 s"`, `"5 min"`,
 *   `"1 h 20 min"`, `"3 days"`, `"500 ms"`.
 */
export type DurationStyle = "words" | "compact";

const LARGEST_FIRST = ["d", "h", "min", "s", "ms"] as const;

/**
 * THE duration formatter of the platform (UI, notifications, AI summaries).
 * Every surface that shows a duration calls it, so the same duration reads
 * the same everywhere; `scripts/duration-formatters.test.ts` fails on a new
 * local copy.
 *
 * Whole units, largest first, at most `maxParts` parts (default 2):
 * `300000` -> `"5 minutes"` (words) / `"5 min"` (compact).
 *
 * - `smallest` drops units below it: a shorter non-zero duration reads
 *   `"under 1 minute"` / `"<1 min"` (e.g. a maintenance window).
 * - `fractional` shows a measured duration under a minute with one decimal
 *   (`"1.4 s"`), and keeps whole milliseconds below a second
 *   (latencies, run times).
 * - A negative duration keeps its sign; a non-finite one is `""`.
 */
export function formatDuration({
  ms,
  style = "words",
  smallest = "ms",
  maxParts = 2,
  fractional = false,
}: {
  ms: number;
  style?: DurationStyle;
  smallest?: DurationStorageUnit;
  maxParts?: number;
  fractional?: boolean;
}): string {
  if (!Number.isFinite(ms)) return "";
  const sign = ms < 0 ? "-" : "";
  const abs = Math.abs(ms);
  const smallestSize = DURATION_UNIT_MS[smallest];
  if (abs === 0) {
    const zeroUnit = smallest === "ms" ? "s" : smallest;
    return style === "compact"
      ? shortAmount({ amount: 0, unit: zeroUnit })
      : `0 ${DURATION_UNIT_LABELS[zeroUnit].many}`;
  }
  if (abs < smallestSize) {
    return style === "compact"
      ? `<${shortAmount({ amount: 1, unit: smallest })}`
      : `under 1 ${DURATION_UNIT_LABELS[smallest].one}`;
  }
  if (fractional && abs < DURATION_UNIT_MS.min) {
    const [amount, unit] =
      abs < DURATION_UNIT_MS.s
        ? [String(Math.round(abs)), "ms" as const]
        : [(Math.floor(abs / 100) / 10).toFixed(1), "s" as const];
    return `${sign}${amount} ${DURATION_UNIT_LABELS[unit].short}`;
  }
  const units = LARGEST_FIRST.slice(0, LARGEST_FIRST.indexOf(smallest) + 1);
  const parts: string[] = [];
  let rest = abs;
  for (const unit of units) {
    const size = DURATION_UNIT_MS[unit];
    const amount = Math.floor(rest / size);
    if (amount === 0) continue;
    rest -= amount * size;
    parts.push(
      formatAmount({
        amount,
        unit,
        style,
        whole: parts.length === 0 && (rest < smallestSize || maxParts === 1),
      }),
    );
    if (parts.length === maxParts) break;
  }
  return `${sign}${parts.join(" ")}`;
}

function formatAmount({
  amount,
  unit,
  style,
  whole,
}: {
  amount: number;
  unit: DurationStorageUnit;
  style: DurationStyle;
  /** The only part: words style spells the unit out ("1 hour"). */
  whole: boolean;
}): string {
  if (style === "compact" || !whole) return shortAmount({ amount, unit });
  const labels = DURATION_UNIT_LABELS[unit];
  return `${amount} ${amount === 1 ? labels.one : labels.many}`;
}

/** "5 min", "20 h", "3 days": a day has no short form people read easily. */
function shortAmount({
  amount,
  unit,
}: {
  amount: number;
  unit: DurationStorageUnit;
}): string {
  const labels = DURATION_UNIT_LABELS[unit];
  if (unit === "d") return `${amount} ${amount === 1 ? labels.one : labels.many}`;
  return `${amount} ${labels.short}`;
}

/**
 * Read a stored duration (a number in `storedAs`, or the object form) as
 * milliseconds. `undefined` for an empty or unreadable value.
 */
export function storedDurationToMs({
  value,
  storedAs,
}: {
  value: unknown;
  storedAs: DurationStorage;
}): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (storedAs === "object") {
    const parsed = DurationObjectSchema.safeParse(value);
    if (!parsed.success) return undefined;
    const object = parsed.data;
    if ("seconds" in object) return object.seconds * 1000;
    if ("minutes" in object) return object.minutes * 60_000;
    return object.hours * 3_600_000;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return value * DURATION_UNIT_MS[storedAs];
}

/**
 * Write milliseconds in the field's storage form. A number field gets the
 * value in its unit (rounded to a whole number of that unit, never below 0); an
 * object field gets the largest of seconds / minutes / hours that is whole.
 */
export function msToStoredDuration({
  ms,
  storedAs,
}: {
  ms: number;
  storedAs: DurationStorage;
}): number | DurationObject {
  const safe = Math.max(0, ms);
  if (storedAs !== "object") {
    return Math.round(safe / DURATION_UNIT_MS[storedAs]);
  }
  if (safe !== 0 && safe % 3_600_000 === 0) return { hours: safe / 3_600_000 };
  if (safe !== 0 && safe % 60_000 === 0) return { minutes: safe / 60_000 };
  return { seconds: Math.round(safe / 1000) };
}
