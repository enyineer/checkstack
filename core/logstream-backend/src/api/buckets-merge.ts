import type {
  SeverityBucketPoint,
  PatternBucketPoint,
  BucketGrain,
  StreamSeverityTotals,
} from "@checkstack/logstream-common";
import { SEVERITY_BANDS } from "@checkstack/logstream-common";
import { floorToHour } from "../storage/time";

/**
 * Pure helpers for reads over the two bucket tiers. Recent counts live in the
 * minute tables; the retention job moves counts older than
 * `minuteRetentionHours` into the hourly tables. Each count is in exactly one of
 * them, and which one depends on when the job last ran, so an hour-grain read
 * takes BOTH tiers over the whole window (in one snapshot) and adds them.
 *
 * No IO here (the service supplies the rows via the storage read helpers).
 */

/** Auto-pick minute grain for windows up to this width; hour grain beyond it. */
export const AUTO_MINUTE_MAX_MS = 3 * 60 * 60 * 1000;

/**
 * How much of a window may lie before the rollup boundary at minute grain. "The
 * last 48 hours" with 48 hours of minutes starts a few moments before it.
 */
const ROLLUP_BOUNDARY_SLACK_MS = 10 * 60_000;

/**
 * The grain a window is read at: the wanted one, else by window width (minute
 * for narrow windows, hour for wide ones, to bound the response).
 *
 * Minutes before `boundary` are gone, only their hours are left. A window that
 * reaches back further is answered in hours, whatever was wanted: the caller
 * draws the grain the answer names.
 */
export function resolveGrain({
  from,
  to,
  explicit,
  boundary,
}: {
  from: Date;
  to: Date;
  explicit?: BucketGrain;
  boundary: Date;
}): BucketGrain {
  if (from.getTime() < boundary.getTime() - ROLLUP_BOUNDARY_SLACK_MS) return "hour";
  if (explicit) return explicit;
  return to.getTime() - from.getTime() <= AUTO_MINUTE_MAX_MS
    ? "minute"
    : "hour";
}

/** Where a stream's minute buckets may end: older ones are rolled up to hourly. */
export function rollupBoundary({
  now,
  minuteRetentionHours,
}: {
  now: Date;
  minuteRetentionHours: number;
}): Date {
  return new Date(now.getTime() - minuteRetentionHours * 3_600_000);
}

/**
 * Fold a mix of hour-aligned (coarse) and minute-grain (fine) severity points
 * into one hour-grain series: floor every point to its hour and sum counts per
 * `(hour, band)`. Coarse points are already hour-aligned so flooring is a no-op
 * for them; a transient minute/hour overlap (never expected once the retention
 * job has run) would sum rather than double the same physical row, which is the
 * safe direction. Sorted ascending by bucket then band.
 */
export function sumSeverityPointsByHour(
  points: SeverityBucketPoint[],
): SeverityBucketPoint[] {
  const byKey = new Map<string, SeverityBucketPoint>();
  for (const point of points) {
    const hour = floorToHour(point.bucketStart);
    const key = `${hour.getTime()}|${point.band}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += point.count;
    } else {
      byKey.set(key, {
        bucketStart: hour,
        band: point.band,
        count: point.count,
      });
    }
  }
  return [...byKey.values()].toSorted(
    (a, b) =>
      a.bucketStart.getTime() - b.bucketStart.getTime() ||
      SEVERITY_BANDS.indexOf(a.band) - SEVERITY_BANDS.indexOf(b.band),
  );
}

/**
 * Fold a mix of hour-aligned and minute-grain pattern points into one hour-grain
 * series: floor to the hour and sum counts per `(hour, patternId)`. Sorted
 * ascending by bucket then patternId.
 */
export function sumPatternPointsByHour(
  points: PatternBucketPoint[],
): PatternBucketPoint[] {
  const byKey = new Map<string, PatternBucketPoint>();
  for (const point of points) {
    const hour = floorToHour(point.bucketStart);
    const key = `${hour.getTime()}|${point.patternId}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.count += point.count;
    } else {
      byKey.set(key, {
        bucketStart: hour,
        patternId: point.patternId,
        count: point.count,
      });
    }
  }
  return [...byKey.values()].toSorted(
    (a, b) =>
      a.bucketStart.getTime() - b.bucketStart.getTime() ||
      (a.patternId < b.patternId ? -1 : a.patternId > b.patternId ? 1 : 0),
  );
}

/** Add two severity-total records band-by-band (used to fold cross-tier sums). */
export function addSeverityTotals(
  a: StreamSeverityTotals,
  b: StreamSeverityTotals,
): StreamSeverityTotals {
  return {
    trace: a.trace + b.trace,
    debug: a.debug + b.debug,
    info: a.info + b.info,
    warn: a.warn + b.warn,
    error: a.error + b.error,
    fatal: a.fatal + b.fatal,
  };
}

/** A zeroed severity-total record. */
export const ZERO_SEVERITY_TOTALS: StreamSeverityTotals = {
  trace: 0,
  debug: 0,
  info: 0,
  warn: 0,
  error: 0,
  fatal: 0,
};
