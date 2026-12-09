/**
 * Axis helpers for the chart primitives: "nice" value ticks (round numbers
 * instead of 147ms / 221ms / 285ms) and a time axis with sensible tick density
 * aligned to the viewer's LOCAL clock (the same clock tooltips and the rest of
 * the app display).
 *
 * Pure and framework-free so the tick selection is unit-tested in isolation
 * (see `chart-axis.test.ts`).
 */
import { format } from "date-fns";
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
}: {
  min: number;
  max: number;
  count?: number;
  /** Whole-number ticks only (counts: never "0.5 occurrences"). */
  integer?: boolean;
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

/** Local UTC offset (ms, positive west of UTC) at an instant. */
function offsetAt(t: number): number {
  return new Date(t).getTimezoneOffset() * MINUTE;
}

/** Local-clock ticks for sub-day steps (aligned so 3h ticks read 00:00, 03:00...). */
function subDayTicks({
  from,
  to,
  step,
}: {
  from: number;
  to: number;
  step: number;
}): number[] {
  const ticks: number[] = [];
  // Shift into local wall-clock time, align, shift back; recomputing the offset
  // per tick keeps labels on round local times across a DST change.
  let local = Math.ceil((from - offsetAt(from)) / step) * step;
  for (let guard = 0; guard < 500; guard += 1) {
    const t = local + offsetAt(local);
    if (t > to) break;
    if (t >= from) ticks.push(t);
    local += step;
  }
  return ticks;
}

/** Local-midnight ticks every `days` days (calendar-aware: DST safe). */
function dayTicks({
  from,
  to,
  days,
}: {
  from: number;
  to: number;
  days: number;
}): number[] {
  const ticks: number[] = [];
  const cursor = new Date(from);
  cursor.setHours(0, 0, 0, 0);
  if (cursor.getTime() < from) cursor.setDate(cursor.getDate() + 1);
  // Align multi-day steps to a stable day-of-epoch grid so ticks do not jump
  // around as the window slides.
  if (days > 1) {
    const epochDay = Math.floor(cursor.getTime() / DAY);
    const rem = epochDay % days;
    if (rem !== 0) cursor.setDate(cursor.getDate() + (days - rem));
  }
  for (let guard = 0; guard < 500 && cursor.getTime() <= to; guard += 1) {
    ticks.push(cursor.getTime());
    cursor.setDate(cursor.getDate() + days);
  }
  return ticks;
}

function isLocalMidnight(t: number): boolean {
  const d = new Date(t);
  return d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0;
}

/**
 * Time-axis ticks for `[from, to]` (ms epoch): at most `maxTicks`, on round
 * local times (00:00 / 06:00 / 12:00 ...), labelled with the time of day for
 * sub-day steps and the date for day steps. When a sub-day axis crosses
 * midnight the midnight tick shows the date so the day change is visible.
 * A zero-width window yields one tick at that instant.
 */
export function timeTicks({
  from,
  to,
  maxTicks = 5,
}: {
  from: number;
  to: number;
  maxTicks?: number;
}): TimeTick[] {
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  if (from === to) return [{ t: from, label: format(new Date(from), "HH:mm") }];
  const spanMs = to - from;
  const step = pickTimeStep({ spanMs, maxTicks: Math.max(1, maxTicks) });
  const times =
    step >= DAY
      ? dayTicks({ from, to, days: Math.round(step / DAY) })
      : subDayTicks({ from, to, step });
  const crossesDay = spanMs > DAY || times.some((t) => isLocalMidnight(t));
  return times.map((t) => {
    let label: string;
    if (step >= DAY) {
      label = format(new Date(t), "MMM d");
    } else if (crossesDay && isLocalMidnight(t)) {
      label = format(new Date(t), "MMM d");
    } else if (step < MINUTE) {
      label = format(new Date(t), "HH:mm:ss");
    } else {
      label = format(new Date(t), "HH:mm");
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
