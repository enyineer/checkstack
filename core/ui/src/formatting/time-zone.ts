import { formatClockParts } from "./clock";

/**
 * The user's display time zone for chart axes, tooltips and the shared
 * timestamp formatters.
 *
 * A preference is `"local"` (the browser's zone, the default), `"utc"`, or an
 * IANA zone name such as `"Europe/Berlin"`. The value lives in a tiny store on
 * `globalThis` (not a module variable): `@checkstack/ui` is bundled per
 * consumer, and the shell, the theme plugin and every chart must share ONE
 * value. The theme plugin loads the saved preference from the server and
 * writes it here; localStorage only caches it for the first paint.
 *
 * Pure of React: the `useTimeZonePreference` hook lives in `hooks/`.
 */

/** A zone preference: `local`, `utc` or an IANA zone id. */
export type TimeZonePreference = string;

export const LOCAL_TIME_ZONE = "local";
export const UTC_TIME_ZONE = "utc";

/** localStorage key caching the preference (the server is the source of truth). */
export const TIME_ZONE_STORAGE_KEY = "checkstack-ui-time-zone";

/** True when `zone` is an IANA zone id the runtime knows. */
export function isValidIanaZone({ zone }: { zone: string }): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** True for `local`, `utc` or a known IANA zone. */
export function isValidTimeZonePreference({
  value,
}: {
  value: string;
}): boolean {
  return (
    value === LOCAL_TIME_ZONE ||
    value === UTC_TIME_ZONE ||
    isValidIanaZone({ zone: value })
  );
}

/** A usable preference: the value, or `local` when it is missing or unknown. */
export function normalizeTimeZonePreference({
  value,
}: {
  value: string | null | undefined;
}): TimeZonePreference {
  return value && isValidTimeZonePreference({ value }) ? value : LOCAL_TIME_ZONE;
}

/**
 * The IANA zone to hand to `Intl`, or `undefined` for the browser's own zone.
 */
export function resolveIntlZone({
  preference,
}: {
  preference: TimeZonePreference;
}): string | undefined {
  if (preference === LOCAL_TIME_ZONE) return undefined;
  if (preference === UTC_TIME_ZONE) return "UTC";
  return isValidIanaZone({ zone: preference }) ? preference : undefined;
}

// ---- store ---------------------------------------------------------------

interface TimeZoneStore {
  preference: TimeZonePreference;
  listeners: Set<() => void>;
}

const STORE_KEY = Symbol.for("checkstack.ui.time-zone-store");

function readCached(): TimeZonePreference {
  try {
    return normalizeTimeZonePreference({
      value: globalThis.localStorage?.getItem(TIME_ZONE_STORAGE_KEY),
    });
  } catch {
    return LOCAL_TIME_ZONE;
  }
}

function store(): TimeZoneStore {
  const holder = globalThis as unknown as Record<symbol, TimeZoneStore>;
  holder[STORE_KEY] ??= { preference: readCached(), listeners: new Set() };
  return holder[STORE_KEY];
}

/** The current preference. */
export function getTimeZonePreference(): TimeZonePreference {
  return store().preference;
}

/** Change the preference, cache it and notify subscribers. */
export function setTimeZonePreference({
  preference,
}: {
  preference: TimeZonePreference;
}): void {
  const next = normalizeTimeZonePreference({ value: preference });
  const s = store();
  if (s.preference === next) return;
  s.preference = next;
  try {
    globalThis.localStorage?.setItem(TIME_ZONE_STORAGE_KEY, next);
  } catch {
    // Storage may be unavailable (private mode): the in-memory value still works.
  }
  for (const listener of s.listeners) listener();
}

/** Subscribe to changes; returns the unsubscribe function. */
export function subscribeTimeZonePreference(listener: () => void): () => void {
  const s = store();
  s.listeners.add(listener);
  return () => s.listeners.delete(listener);
}

// ---- zoned time math ------------------------------------------------------

/** @perCopy a cache of formatters. */
const PART_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

function partFormatter({
  zone,
}: {
  zone: string | undefined;
}): Intl.DateTimeFormat {
  const key = zone ?? "";
  let formatter = PART_FORMATTERS.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    PART_FORMATTERS.set(key, formatter);
  }
  return formatter;
}

/** Wall-clock fields of an instant in a zone. */
export interface ZonedParts {
  year: number;
  /** 1-12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** The wall-clock fields of `t` (ms epoch) in `zone` (undefined = browser zone). */
export function zonedParts({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): ZonedParts {
  const parts = partFormatter({ zone }).formatToParts(new Date(t));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

/** Offset of `zone` from UTC at `t`, in ms (positive east of UTC). */
export function zoneOffsetMs({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): number {
  const p = zonedParts({ t, zone });
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(t / 1000) * 1000;
}

/**
 * The instant (ms epoch) of a wall-clock time in `zone`, the reverse of
 * {@link zonedParts}. Where the clocks change it answers as `new Date(...)`
 * does: a time that is skipped moves forward, a time that occurs twice is the
 * first one.
 */
export function instantOfZonedParts({
  parts,
  zone,
}: {
  parts: Omit<ZonedParts, "second">;
  zone: string | undefined;
}): number {
  const wall = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  const dayMs = 24 * 60 * 60 * 1000;
  const before = zoneOffsetMs({ t: wall - dayMs, zone });
  const after = zoneOffsetMs({ t: wall + dayMs, zone });
  for (const offset of [before, after]) {
    if (zoneOffsetMs({ t: wall - offset, zone }) === offset) return wall - offset;
  }
  return wall - before;
}

/** The instant of the zone's midnight at or before `t`. */
export function startOfZonedDay({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): number {
  const p = zonedParts({ t, zone });
  const wallMidnight = Date.UTC(p.year, p.month - 1, p.day);
  // The offset can differ between `t` and midnight (DST change that day), so
  // resolve the offset at the candidate instant itself.
  let candidate = wallMidnight - zoneOffsetMs({ t, zone });
  candidate = wallMidnight - zoneOffsetMs({ t: candidate, zone });
  return candidate;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "Jun 15" in the zone. */
export function formatZonedMonthDay({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): string {
  const p = zonedParts({ t, zone });
  return `${MONTHS[p.month - 1]} ${p.day}`;
}

/**
 * "2:30 PM" (or "14:30" on a 24-hour clock; seconds on request) in the zone,
 * on the viewer's clock convention (see `formatClockParts`).
 */
export function formatZonedClock({
  t,
  zone,
  seconds = false,
}: {
  t: number;
  zone: string | undefined;
  seconds?: boolean;
}): string {
  const p = zonedParts({ t, zone });
  return formatClockParts({
    hour: p.hour,
    minute: p.minute,
    ...(seconds ? { second: p.second } : {}),
  });
}

/** Short zone name at `t` ("UTC", "CET", "GMT+2"). */
export function zoneAbbreviation({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): string {
  const name = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    timeZoneName: "short",
  })
    .formatToParts(new Date(t))
    .find((p) => p.type === "timeZoneName")?.value;
  return name ?? "";
}

/**
 * Time-axis title / tooltip suffix for the active preference at `t`:
 * "UTC", or the zone abbreviation ("CEST"), or "Europe/Berlin" is NOT shown -
 * the abbreviation is what readers recognize.
 */
export function timeZoneLabel({
  t,
  preference = getTimeZonePreference(),
}: {
  t: number;
  preference?: TimeZonePreference;
}): string {
  return zoneAbbreviation({ t, zone: resolveIntlZone({ preference }) });
}

/** "Jun 15, 14:30 CEST" in the active preference. */
export function formatChartTimestamp({
  t,
  seconds = false,
  preference = getTimeZonePreference(),
}: {
  t: number;
  seconds?: boolean;
  preference?: TimeZonePreference;
}): string {
  const zone = resolveIntlZone({ preference });
  return `${formatZonedMonthDay({ t, zone })}, ${formatZonedClock({ t, zone, seconds })} ${zoneAbbreviation({ t, zone })}`;
}

/** "Jun 15, 10:20 to 10:30 CEST" (or both dates when the span crosses midnight). */
export function formatChartTimeSpan({
  from,
  to,
  preference = getTimeZonePreference(),
}: {
  from: number;
  to: number;
  preference?: TimeZonePreference;
}): string {
  const zone = resolveIntlZone({ preference });
  const label = zoneAbbreviation({ t: from, zone });
  const day = (t: number) => formatZonedMonthDay({ t, zone });
  const clock = (t: number) => formatZonedClock({ t, zone });
  return day(from) === day(to)
    ? `${day(from)}, ${clock(from)} to ${clock(to)} ${label}`
    : `${day(from)}, ${clock(from)} to ${day(to)}, ${clock(to)} ${label}`;
}

/**
 * The Intl `timeZone` of the user's display preference (`undefined` = the
 * browser's own). Pass it to `toLocale*String` / `Intl.DateTimeFormat` when a
 * custom format is needed and `formatDateTime` / `formatTime` do not fit.
 */
export function getDisplayIntlZone(): string | undefined {
  return resolveIntlZone({ preference: getTimeZonePreference() });
}
