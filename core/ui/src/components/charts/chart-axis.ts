/**
 * Axis helpers for the chart primitives: "nice" value ticks (round numbers
 * instead of 147ms / 221ms / 285ms) and a time axis with sensible tick density
 * aligned to the user's display time zone (local, UTC or a named zone: the
 * same clock tooltips and the rest of the app display).
 *
 * Pure and framework-free so the tick selection is unit-tested in isolation
 * (see `chart-axis.test.ts`).
 */
import {
  formatZonedClock,
  formatZonedMonthDay,
  getTimeZonePreference,
  resolveIntlZone,
  startOfZonedDay,
  zoneOffsetMs,
  zonedParts,
  type TimeZonePreference,
} from "../../formatting/time-zone";
import type { Range } from "./chart-math";

/** Result of {@link niceTicks}. */
export interface NiceAxis {
  /** The extended domain: starts and ends on a tick, so no tick floats mid-gap. */
  domain: Range;
  /** Tick values, ascending, evenly spaced by `step`. */
  ticks: number[];
  /** Distance between adjacent ticks. */
  step: number;
}

/** Round a raw step up to 1 / 2 / 5 x 10^n. */
function niceStep(raw: number): number {
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const normalized = raw / magnitude;
  let nice = 10;
  if (normalized <= 1) nice = 1;
  else if (normalized <= 2) nice = 2;
  else if (normalized <= 5) nice = 5;
  return nice * magnitude;
}

/** Remove binary-float noise (0.30000000000000004) from a tick value. */
function cleanTick({ value, step }: { value: number; step: number }): number {
  const decimals = Math.max(0, 1 - Math.floor(Math.log10(step)));
  return Number(value.toFixed(Math.min(decimals + 2, 12)));
}

/**
 * Compute round value ticks covering `[min, max]` with roughly `count`
 * intervals. The returned domain is extended to the first/last tick, so the
 * plotted data never touches (or clips at) the plot edge and gridlines always
 * sit on round numbers.
 *
 * With `integer`, ticks are whole numbers (step >= 1).
 *
 * A flat range (min === max) is expanded around the value (or 0..1 for zero)
 * so a constant series still draws as a centered line with real ticks.
 */
export function niceTicks({
  min,
  max,
  count = 4,
  integer = false,
  ceiling,
}: {
  min: number;
  max: number;
  count?: number;
  /** Whole-number ticks only (counts: never "0.5 occurrences"). */
  integer?: boolean;
  /**
   * Hard upper bound (100 for a percentage): the domain and ticks never go
   * above it, so an availability chart has no "120%" gridline.
   */
  ceiling?: number;
}): NiceAxis {
  let lo = min;
  let hi = max;
  if (lo === hi) {
    if (lo === 0) {
      hi = 1;
    } else {
      const pad = Math.abs(lo) * 0.1;
      lo -= pad;
      hi += pad;
    }
  }
  let step = niceStep((hi - lo) / Math.max(1, count));
  if (integer) step = Math.max(1, Math.round(step));
  const first = Math.floor(lo / step);
  const last = Math.ceil(hi / step);
  const ticks: number[] = [];
  for (let i = first; i <= last; i += 1) {
    ticks.push(cleanTick({ value: i * step, step }));
  }
  if (ceiling !== undefined && (ticks.at(-1) ?? 0) > ceiling) {
    const kept = ticks.filter((tick) => tick < ceiling);
    kept.push(ceiling);
    const clamped = { min: kept[0], max: ceiling };
    return { domain: clamped, ticks: kept, step };
  }
  const domain = { min: ticks[0], max: ticks.at(-1) ?? ticks[0] };
  return { domain, ticks, step };
}

/**
 * Number of decimals needed so tick labels at `step` spacing are all distinct
 * ("0.25" steps need 2, whole steps need 0).
 */
export function tickDecimals({ step }: { step: number }): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  for (let decimals = 0; decimals < 6; decimals += 1) {
    const scaled = step * 10 ** decimals;
    if (Math.abs(scaled - Math.round(scaled)) < 1e-9) return decimals;
  }
  return 6;
}

/**
 * Default y-tick label when the caller supplies no formatter: thousands
 * compacted (12.5K), decimals only as fine as the tick step requires.
 */
export function formatTickNumber({
  value,
  step,
}: {
  value: number;
  step: number;
}): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 10_000) return `${trim(value / 1000)}K`;
  return value.toFixed(tickDecimals({ step }));
}

function trim(value: number): string {
  return String(Number(value.toFixed(1)));
}

/** A tick on the time axis. */
export interface TimeTick {
  /** Millisecond epoch. */
  t: number;
  /** Ready-to-draw label. */
  label: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Candidate steps, smallest first. Day-or-longer steps align to local days. */
const TIME_STEPS: ReadonlyArray<number> = [
  SECOND,
  5 * SECOND,
  15 * SECOND,
  30 * SECOND,
  MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  15 * MINUTE,
  30 * MINUTE,
  HOUR,
  3 * HOUR,
  6 * HOUR,
  12 * HOUR,
  DAY,
  2 * DAY,
  7 * DAY,
  14 * DAY,
  30 * DAY,
  90 * DAY,
];

function pickTimeStep({
  spanMs,
  maxTicks,
}: {
  spanMs: number;
  maxTicks: number;
}): number {
  const found = TIME_STEPS.find((step) => spanMs / step <= maxTicks);
  return found ?? TIME_STEPS.at(-1) ?? DAY;
}

/** Zone-local ticks for sub-day steps (aligned so 3h ticks read 00:00, 03:00...). */
function subDayTicks({
  from,
  to,
  step,
  zone,
}: {
  from: number;
  to: number;
  step: number;
  zone: string | undefined;
}): number[] {
  const ticks: number[] = [];
  // Shift into the zone's wall-clock time, align, shift back; recomputing the
  // offset per tick keeps labels on round times across a DST change.
  let local = Math.ceil((from + zoneOffsetMs({ t: from, zone })) / step) * step;
  for (let guard = 0; guard < 500; guard += 1) {
    const t = local - zoneOffsetMs({ t: local, zone });
    if (t > to) break;
    if (t >= from) ticks.push(t);
    local += step;
  }
  return ticks;
}

/** Zone-midnight ticks every `days` days (calendar-aware: DST safe). */
function dayTicks({
  from,
  to,
  days,
  zone,
}: {
  from: number;
  to: number;
  days: number;
  zone: string | undefined;
}): number[] {
  const ticks: number[] = [];
  let cursor = startOfZonedDay({ t: from, zone });
  if (cursor < from) {
    cursor = startOfZonedDay({ t: cursor + 36 * HOUR, zone });
  }
  // Align multi-day steps to a stable day-of-epoch grid so ticks do not jump
  // around as the window slides.
  if (days > 1) {
    const epochDay = Math.round(cursor / DAY);
    const rem = epochDay % days;
    for (let i = 0; rem !== 0 && i < days - rem; i += 1) {
      cursor = startOfZonedDay({ t: cursor + 36 * HOUR, zone });
    }
  }
  for (let guard = 0; guard < 500 && cursor <= to; guard += 1) {
    ticks.push(cursor);
    for (let i = 0; i < days; i += 1) {
      cursor = startOfZonedDay({ t: cursor + 36 * HOUR, zone });
    }
  }
  return ticks;
}

function isZonedMidnight({
  t,
  zone,
}: {
  t: number;
  zone: string | undefined;
}): boolean {
  const p = zonedParts({ t, zone });
  return p.hour === 0 && p.minute === 0 && p.second === 0;
}

/**
 * Time-axis ticks for `[from, to]` (ms epoch): at most `maxTicks`, on round
 * times of the display zone (the user's preference: local, UTC or a named
 * zone; 00:00 / 06:00 / 12:00 ...), labelled with the time of day for sub-day
 * steps and the date for day steps. When a sub-day axis crosses midnight the
 * midnight tick shows the date so the day change is visible. A zero-width
 * window yields one tick at that instant.
 */
export function timeTicks({
  from,
  to,
  maxTicks = 5,
  preference = getTimeZonePreference(),
}: {
  from: number;
  to: number;
  maxTicks?: number;
  /** Zone preference; defaults to the user's. */
  preference?: TimeZonePreference;
}): TimeTick[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  const zone = resolveIntlZone({ preference });
  if (from === to) return [{ t: from, label: formatZonedClock({ t: from, zone }) }];
  const spanMs = to - from;
  const step = pickTimeStep({ spanMs, maxTicks: Math.max(1, maxTicks) });
  const times =
    step >= DAY
      ? dayTicks({ from, to, days: Math.round(step / DAY), zone })
      : subDayTicks({ from, to, step, zone });
  const crossesDay =
    spanMs > DAY || times.some((t) => isZonedMidnight({ t, zone }));
  return times.map((t) => {
    let label: string;
    if (step >= DAY) {
      label = formatZonedMonthDay({ t, zone });
    } else if (crossesDay && isZonedMidnight({ t, zone })) {
      label = formatZonedMonthDay({ t, zone });
    } else {
      label = formatZonedClock({ t, zone, seconds: step < MINUTE });
    }
    return { t, label };
  });
}

/**
 * Drop ticks whose label repeats the previous one (a coarse formatter can map
 * several distinct tick values to the same text), keeping the first.
 */
export function dedupeTickLabels<T extends { label: string }>(
  ticks: ReadonlyArray<T>,
): T[] {
  const out: T[] = [];
  for (const tick of ticks) {
    if (out.at(-1)?.label !== tick.label) out.push(tick);
  }
  return out;
}
