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
    throw new Error(
      `"${literal}" is not a duration. Write a number and a unit, e.g. "30s", "5m", "1h" or "7d".`,
    );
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
 * A duration in plain words: `90000` -> `"1 min 30 s"`, `3600000` -> `"1 hour"`,
 * `500` -> `"500 ms"`. Whole units only, largest first, at most two parts.
 */
export function formatDuration({ ms }: { ms: number }): string {
  if (!Number.isFinite(ms)) return "";
  if (ms === 0) return "0 seconds";
  const parts: string[] = [];
  let rest = Math.abs(ms);
  for (const unit of ["d", "h", "min", "s", "ms"] as const) {
    const size = DURATION_UNIT_MS[unit];
    const amount = Math.floor(rest / size);
    if (amount === 0) continue;
    rest -= amount * size;
    parts.push(formatAmount({ amount, unit, long: parts.length === 0 && rest === 0 }));
    if (parts.length === 2) break;
  }
  return parts.join(" ");
}

function formatAmount({
  amount,
  unit,
  long,
}: {
  amount: number;
  unit: DurationStorageUnit;
  long: boolean;
}): string {
  const labels = DURATION_UNIT_LABELS[unit];
  if (long) return `${amount} ${amount === 1 ? labels.one : labels.many}`;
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
