/**
 * Pure assembly of the run-statistics report: window totals plus a small,
 * capped time series of buckets, so a reader can answer "how often / how much
 * downtime / uptime over the last N days" without pulling rows. The counting
 * happens in the database (`run-stats-query.ts`); this folds its few rows per
 * bucket into the report.
 *
 * Bucketing is uniform over [startDate, endDate): the window is split into at
 * most `maxBuckets` equal intervals. Buckets with no runs are omitted (a reader
 * sees each bucket's own `start`/`end`, so gaps are unambiguous).
 */

/** What the database counted for one bucket, from one source of runs. */
export interface RunStatsPart {
  /** Bucket index; `null` = the whole window (exact percentiles). */
  bucket: number | null;
  runCount: number;
  healthy: number;
  degraded: number;
  unhealthy: number;
  latencySumMs: number;
  /** Runs that carry a latency. */
  latencyCount: number;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  p95LatencyMs: number | null;
  /** When the oldest counted run (or hourly / daily summary) started. */
  firstRunAt: Date;
}

/** The uniform buckets of a window. */
export function runStatsBuckets({
  startDate,
  endDate,
  maxBuckets,
}: {
  startDate: Date;
  endDate: Date;
  maxBuckets: number;
}): { count: number; intervalMs: number } {
  const count = Math.max(1, Math.ceil(maxBuckets));
  const rangeMs = Math.max(1, endDate.getTime() - startDate.getTime());
  // At least 1s per bucket.
  return { count, intervalMs: Math.max(1000, Math.ceil(rangeMs / count)) };
}

export interface RunStatsBucket {
  start: string;
  end: string;
  runCount: number;
  healthy: number;
  degraded: number;
  unhealthy: number;
  /** Percent of runs that were healthy, 0-100, rounded to 1 decimal. */
  uptimePct: number;
  avgLatencyMs?: number;
  p95LatencyMs?: number;
}

export interface RunStatsTotal {
  runCount: number;
  healthy: number;
  degraded: number;
  unhealthy: number;
  uptimePct: number;
  avgLatencyMs?: number;
  minLatencyMs?: number;
  maxLatencyMs?: number;
  p95LatencyMs?: number;
}

export interface RunStats {
  window: { start: string; end: string };
  bucketIntervalSeconds: number;
  /** When the oldest counted run happened; absent without runs. */
  firstRunAt?: string;
  total: RunStatsTotal;
  buckets: RunStatsBucket[];
}

/** Healthy / (total) as a 0-100 percentage, 1 decimal. 0 runs -> 0. */
function uptimePct({
  healthy,
  runCount,
}: {
  healthy: number;
  runCount: number;
}): number {
  if (runCount === 0) return 0;
  return Math.round((healthy / runCount) * 1000) / 10;
}

/** Combine parts that count different runs. */
function foldParts(parts: RunStatsPart[]): RunStatsTotal {
  const sum = (pick: (part: RunStatsPart) => number) =>
    parts.reduce((total, part) => total + pick(part), 0);
  const known = (pick: (part: RunStatsPart) => number | null) =>
    parts.map((part) => pick(part)).filter((value) => value !== null);
  const runCount = sum((part) => part.runCount);
  const healthy = sum((part) => part.healthy);
  const latencyCount = sum((part) => part.latencyCount);
  const min = known((part) => part.minLatencyMs);
  const max = known((part) => part.maxLatencyMs);
  // Percentiles cannot be added up: the highest one is the upper bound, as in
  // the hourly and daily summaries.
  const p95 = known((part) => part.p95LatencyMs);
  return {
    runCount,
    healthy,
    degraded: sum((part) => part.degraded),
    unhealthy: sum((part) => part.unhealthy),
    uptimePct: uptimePct({ healthy, runCount }),
    ...(latencyCount > 0
      ? { avgLatencyMs: Math.round(sum((part) => part.latencySumMs) / latencyCount) }
      : {}),
    ...(min.length > 0 ? { minLatencyMs: Math.min(...min) } : {}),
    ...(max.length > 0 ? { maxLatencyMs: Math.max(...max) } : {}),
    ...(p95.length > 0 ? { p95LatencyMs: Math.max(...p95) } : {}),
  };
}

export function summarizeRunStats({
  parts,
  startDate,
  endDate,
  maxBuckets,
}: {
  parts: RunStatsPart[];
  startDate: Date;
  endDate: Date;
  maxBuckets: number;
}): RunStats {
  const { intervalMs } = runStatsBuckets({ startDate, endDate, maxBuckets });
  const whole = parts.filter((part) => part.bucket === null);
  const byBucket = Map.groupBy(
    parts.filter((part) => part.bucket !== null),
    (part) => part.bucket ?? 0,
  );
  const buckets = [...byBucket.entries()]
    .toSorted(([a], [b]) => a - b)
    .map(([index, bucketParts]): RunStatsBucket => {
      const { minLatencyMs: _min, maxLatencyMs: _max, ...counts } = foldParts(bucketParts);
      const start = startDate.getTime() + index * intervalMs;
      return {
        start: new Date(start).toISOString(),
        end: new Date(Math.min(endDate.getTime(), start + intervalMs)).toISOString(),
        ...counts,
      };
    });
  const first = whole.map((part) => part.firstRunAt.getTime());
  return {
    window: { start: startDate.toISOString(), end: endDate.toISOString() },
    bucketIntervalSeconds: Math.round(intervalMs / 1000),
    ...(first.length > 0 ? { firstRunAt: new Date(Math.min(...first)).toISOString() } : {}),
    total: foldParts(whole),
    buckets,
  };
}
