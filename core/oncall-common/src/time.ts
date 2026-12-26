/**
 * Wall-clock helpers for schedules. Pure: no clock, no I/O, no dependency.
 * Time zones are IANA names resolved with `Intl`, so a rotation handoff at
 * "09:00" stays at 09:00 local time across a DST change.
 */

export interface ZonedParts {
  year: number;
  /** 1-12. */
  month: number;
  /** 1-31. */
  day: number;
  /** 0-23. */
  hour: number;
  /** 0-59. */
  minute: number;
}

const HM_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @perCopy a cache of formatters. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor({ timeZone }: { timeZone: string }): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Whether `timeZone` is an IANA zone this runtime knows. */
export function isValidTimeZone({ timeZone }: { timeZone: string }): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Minutes since local midnight for an `HH:MM` string. Throws on bad input. */
export function hmToMinutes({ value }: { value: string }): number {
  const match = HM_PATTERN.exec(value);
  if (!match) throw new Error(`Invalid time of day: ${value}`);
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Year, month and day of a `YYYY-MM-DD` string. Throws on bad input. */
export function parseLocalDate({ value }: { value: string }): {
  year: number;
  month: number;
  day: number;
} {
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new Error(`Invalid date: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date: ${value}`);
  }
  return { year, month, day };
}

/** The wall-clock time `at` has in `timeZone`. */
export function zonedParts({
  at,
  timeZone,
}: {
  at: Date;
  timeZone: string;
}): ZonedParts {
  const parts = formatterFor({ timeZone }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
  };
}

/** Offset (ms) of `timeZone` from UTC at the instant `at`. */
function offsetMs({ at, timeZone }: { at: Date; timeZone: string }): number {
  const p = zonedParts({ at, timeZone });
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(at.getTime() / 60_000) * 60_000;
}

/**
 * The UTC instant at which the wall clock of `timeZone` reads the given local
 * date and time. Day/month overflow rolls over (`day: 32` is the 1st of next
 * month). A wall time that does not exist (DST gap) resolves to a nearby real
 * instant; an ambiguous one (DST overlap) resolves to the earlier instant. Both
 * are deterministic, so every pod computes the same handoff.
 */
export function zonedTimeToUtc({
  timeZone,
  year,
  month,
  day,
  hour,
  minute,
}: { timeZone: string } & ZonedParts): Date {
  const wanted = Date.UTC(year, month - 1, day, hour, minute);
  let guess = wanted - offsetMs({ at: new Date(wanted), timeZone });
  guess = wanted - offsetMs({ at: new Date(guess), timeZone });
  return new Date(guess);
}

/** ISO weekday (1 = Monday ... 7 = Sunday) of a calendar date. */
export function isoWeekday({
  year,
  month,
  day,
}: {
  year: number;
  month: number;
  day: number;
}): number {
  const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** The calendar date `days` after (or before, when negative) a date. */
export function addCalendarDays({
  year,
  month,
  day,
  days,
}: {
  year: number;
  month: number;
  day: number;
  days: number;
}): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}
