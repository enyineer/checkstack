/**
 * Date / time formatting helpers.
 *
 * All helpers use the runtime locale (we pass `undefined` as the locale to the
 * `Intl` / `toLocale*` APIs instead of hardcoding `"en-US"`), so values render
 * in the user's preferred locale. They accept a `Date`, an ISO/parseable
 * string, or a numeric epoch (milliseconds) and return an empty string for
 * absent or invalid input so callers never surface "Invalid Date" in the UI.
 *
 * They render in the user's display time zone preference (Settings >
 * Appearance: local time, UTC or a named zone, see `time-zone.ts`).
 */

import { formatClockParts } from "./clock";
import { getTimeZonePreference, resolveIntlZone, zonedParts } from "./time-zone";

export type DateInput = Date | string | number;

/** Coerce a {@link DateInput} into a valid `Date`, or `null` if unparseable. */
function toDate(value: DateInput | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

/** The user's display zone (`undefined` = the browser's own). */
function zone(): string | undefined {
  return resolveIntlZone({ preference: getTimeZonePreference() });
}

/** Default options for a short human-readable date (e.g. "Jan 5, 2025"). */
const DATE_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
};

/** Default options for a short human-readable date with time of day. */
const DATE_TIME_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
};

/**
 * Format a date value as a short, locale-aware date string (e.g. "Jan 5,
 * 2025"). Returns an empty string for absent or invalid input.
 */
export function formatDate(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleDateString(undefined, { ...DATE_FORMAT_OPTIONS, timeZone: zone() });
}

/**
 * Format a date value as a short, locale-aware date-and-time string (e.g.
 * "Jan 5, 2025, 02:30 PM"). Returns an empty string for absent or invalid
 * input.
 */
export function formatDateTime(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleString(undefined, { ...DATE_TIME_FORMAT_OPTIONS, timeZone: zone() });
}

/**
 * Like {@link formatDateTime} with the seconds ("Jan 5, 2025, 2:30:05 PM"),
 * for run and audit timestamps that must be exact. Renders in the display
 * zone, unlike a raw `date-fns` `format(date, "PPpp")` (which uses the
 * browser zone and ignores the user's preference).
 */
export function formatDateTimeSeconds(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleString(undefined, {
    ...DATE_TIME_FORMAT_OPTIONS,
    second: "2-digit",
    timeZone: zone(),
  });
}

/**
 * Like {@link formatDateTimeSeconds} with milliseconds ("Jan 5, 2025,
 * 2:30:05.123 PM"), for things that start and end within one second, such as
 * the steps of a trace.
 */
export function formatDateTimeMilliseconds(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleString(undefined, {
    ...DATE_TIME_FORMAT_OPTIONS,
    second: "2-digit",
    fractionalSecondDigits: 3,
    timeZone: zone(),
  });
}

/**
 * Format a date value as a time-of-day string with seconds on the viewer's
 * clock ("3:37:05 PM", or "15:37:05" on a 24-hour clock). Returns an empty
 * string for absent or invalid input.
 */
export function formatTime(value: DateInput | null | undefined): string {
  const date = toDate(value);
  if (!date) return "";
  const parts = zonedParts({ t: date.getTime(), zone: zone() });
  return formatClockParts({ hour: parts.hour, minute: parts.minute, second: parts.second });
}

/**
 * Format the time of day only, in the viewer's locale clock (12-hour in
 * en-US: "3:37 PM", never "03:37 PM"; 24-hour where the locale uses it).
 * `timeZone` overrides the display zone (a schedule shown in its own zone).
 * Every "at <time>" in the product goes through this or
 * {@link formatWeekdayDateTime}, so one page never mixes 12h and 24h.
 */
export function formatClockTime({
  value,
  timeZone,
}: {
  value: DateInput | null | undefined;
  timeZone?: string;
}): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone ?? zone(),
  });
}

/**
 * Format a short weekday + date + time ("Fri, Dec 25, 4:00 PM") in the
 * viewer's locale clock. `timeZone` overrides the display zone.
 */
export function formatWeekdayDateTime({
  value,
  timeZone,
}: {
  value: DateInput | null | undefined;
  timeZone?: string;
}): string {
  const date = toDate(value);
  if (!date) return "";
  return date.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: timeZone ?? zone(),
  });
}
