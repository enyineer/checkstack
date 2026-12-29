/**
 * Windowed bucket reads + cross-tier merge for the `getMetricBuckets` chart
 * endpoint. A point is one aggregated bucket across ALL series matching a
 * `(metricName, labelFilters)` selection, at one tier. At HOUR grain the old part
 * comes from the hourly tier and the still-fine recent part is folded from the
 * minute tier, then merged - mirroring the logstream buckets-merge precedent.
 *
 * The pure helpers (grain choice, hour fold, merge) are
 * unit-tested; the grouped DB reads run under the API service.
 */

import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { and, asc, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { unionAll } from "drizzle-orm/pg-core";
import type {
  BucketGrain,
  MetricBucketPoint,
} from "@checkstack/metricstream-common";
import * as schema from "../schema";
import { metricMinuteBuckets, metricHourlyBuckets } from "../schema";
import {
  BASELINE_LOOKBACK_MS,
  chunk,
  floorToHour,
  isFiniteBucket,
  STORAGE_CHUNK_SIZE,
} from "../storage";

const GRAIN_SECONDS: Record<BucketGrain, number> = { minute: 60, hour: 3600 };

type Runner = ScopedQueryRunner<typeof schema>;

/** Above this window width, default to hour grain (minute detail is too dense). */
export const MINUTE_TIER_MAX_MS = 6 * 3_600_000;

/**
 * How much of a window may lie before the rollup boundary at minute grain. "The
 * last 48 hours" with 48 hours of minutes starts a few moments before it.
 */
const ROLLUP_BOUNDARY_SLACK_MS = 10 * 60_000;

/**
 * The grain a window is read at: the wanted one, else by window width. Pure.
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
  return to.getTime() - from.getTime() <= MINUTE_TIER_MAX_MS ? "minute" : "hour";
}

/** Fold minute-grain points into hour buckets (for the fine part at hour grain). Pure. */
export function foldMetricPointsByHour(
  points: MetricBucketPoint[],
): MetricBucketPoint[] {
  return foldByBucketStart(
    points.map((p) => ({ ...p, bucketStart: floorToHour(p.bucketStart) })),
  );
}

/** Merge two point arrays folding identical `bucketStart`s (same fold rules). Pure. */
export function mergeMetricPoints(
  a: MetricBucketPoint[],
  b: MetricBucketPoint[],
): MetricBucketPoint[] {
  return foldByBucketStart([...a, ...b]);
}

/** Fold points sharing an exact `bucketStart`. Pure. */
function foldByBucketStart(points: MetricBucketPoint[]): MetricBucketPoint[] {
  const byBucket = new Map<number, MetricBucketPoint>();
  const bestLastTs = new Map<number, number>();
  for (const p of points) {
    const key = p.bucketStart.getTime();
    const existing = byBucket.get(key);
    if (!existing) {
      byBucket.set(key, { ...p });
      bestLastTs.set(key, p.lastTs?.getTime() ?? -Infinity);
      continue;
    }
    existing.count += p.count;
    existing.sum += p.sum;
    existing.deltaSum += p.deltaSum;
    existing.increase += p.increase;
    existing.increasePerSecond =
      (existing.increasePerSecond ?? 0) + (p.increasePerSecond ?? 0);
    if (p.min !== null) {
      existing.min = existing.min === null ? p.min : Math.min(existing.min, p.min);
    }
    if (p.max !== null) {
      existing.max = existing.max === null ? p.max : Math.max(existing.max, p.max);
    }
    const pLastTs = p.lastTs?.getTime() ?? -Infinity;
    if (pLastTs >= (bestLastTs.get(key) ?? -Infinity)) {
      existing.last = p.last;
      existing.lastTs = p.lastTs;
      bestLastTs.set(key, pLastTs);
    }
  }
  return [...byBucket.values()].toSorted(
    (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
  );
}

function bucketTable(grain: BucketGrain) {
  return grain === "hour" ? metricHourlyBuckets : metricMinuteBuckets;
}

interface SeriesReadArgs {
  runner: Runner;
  seriesIds: string[];
  from: Date;
  to: Date;
  grain: BucketGrain;
  pointGrain: BucketGrain;
}

/**
 * Subquery: the counter increase of every series and bucket over `[from, to)`.
 * Each series is differenced against ITS OWN previous sample, reset-aware (a
 * decrease means the counter restarted, so the value after it is the increase).
 * Buckets before `from` are read too, so the first bucket has something to be
 * compared with; a series without an earlier one contributes 0.
 *
 * Minute buckets continue where the hourly ones end (the rollup moved the older
 * minutes there), so they are compared across the two tiers.
 *
 * The rate divides by the width of the drawn bucket (`pointGrain`), or by the time
 * since the previous sample when that is longer.
 */
function perSeriesIncreases({
  runner,
  seriesIds,
  from,
  to,
  grain,
  pointGrain,
}: SeriesReadArgs) {
  const samples = (tier: BucketGrain) => {
    const source = bucketTable(tier);
    return runner
      .select({
        seriesId: source.seriesId,
        bucketStart: source.bucketStart,
        last: source.last,
        lastTs: source.lastTs,
        // Only the buckets of the tier being read become points.
        wanted: sql<boolean>`${tier === grain}::boolean`.as("wanted"),
      })
      .from(source)
      .where(
        and(
          inArray(source.seriesId, seriesIds),
          gte(source.bucketStart, new Date(from.getTime() - BASELINE_LOOKBACK_MS[tier])),
          lt(source.bucketStart, to),
          isFiniteBucket(source),
        ),
      );
  };
  const all = (
    grain === "minute"
      ? unionAll(samples("minute"), samples("hour"))
      : samples("hour")
  ).as("samples");
  const previous = runner
    .select({
      seriesId: all.seriesId,
      bucketStart: all.bucketStart,
      wanted: all.wanted,
      last: all.last,
      lastTs: all.lastTs,
      previousLast:
        sql<number | null>`lag(${all.last}) over (partition by ${all.seriesId} order by ${all.lastTs})`.as(
          "previous_last",
        ),
      previousTs:
        sql`lag(${all.lastTs}) over (partition by ${all.seriesId} order by ${all.lastTs})`.as(
          "previous_ts",
        ),
    })
    .from(all)
    .as("with_previous");
  const increase = sql<number>`case when ${previous.previousLast} is null then 0 when ${previous.last} < ${previous.previousLast} then ${previous.last} else ${previous.last} - ${previous.previousLast} end`;
  const seconds = sql`greatest(${GRAIN_SECONDS[pointGrain]}::float8, coalesce(extract(epoch from ${previous.lastTs} - ${previous.previousTs})::float8, 0))`;
  return runner
    .select({
      seriesId: previous.seriesId,
      bucketStart: previous.bucketStart,
      increase: increase.as("increase"),
      increasePerSecond: sql<number>`(${increase}) / ${seconds}`.as(
        "increase_per_second",
      ),
    })
    .from(previous)
    .where(and(gte(previous.bucketStart, from), eq(previous.wanted, true)))
    .as("per_series");
}

/**
 * The cumulative-counter increase per bucket over `[from, to)`, summed across
 * `seriesIds` (see `perSeriesIncreases`). Computed in SQL so a high-cardinality
 * selection returns one row per bucket, not per series.
 */
async function readSeriesIncreases(
  args: SeriesReadArgs,
): Promise<
  Array<{ bucketStart: Date; increase: number; increasePerSecond: number }>
> {
  const perSeries = perSeriesIncreases(args);
  const rows = await args.runner
    .select({
      bucketStart: perSeries.bucketStart,
      increase: sql<string>`coalesce(sum(${perSeries.increase}), 0)`,
      increasePerSecond: sql<string>`coalesce(sum(${perSeries.increasePerSecond}), 0)`,
    })
    .from(perSeries)
    .groupBy(perSeries.bucketStart);
  return rows.map((r) => ({
    bucketStart: r.bucketStart,
    increase: Number(r.increase),
    increasePerSecond: Number(r.increasePerSecond),
  }));
}

/**
 * Read per-bucket points aggregated across `seriesIds` over `[from, to)` at one
 * tier. Three grouped reads folded by `bucketStart`: the additive/extrema
 * aggregate, and the latest sample (`last`/`lastTs` by newest `lastTs`), plus the
 * per-series counter increase (`readSeriesIncreases`). Chunked
 * over the series id set (partial per-chunk aggregates are folded in memory).
 */
export async function readBucketPoints({
  runner,
  seriesIds,
  from,
  to,
  grain,
  pointGrain = grain,
}: {
  runner: Runner;
  seriesIds: string[];
  from: Date;
  to: Date;
  /** The tier to read. */
  grain: BucketGrain;
  /** The grain the points are drawn at, when they are folded afterwards. */
  pointGrain?: BucketGrain;
}): Promise<MetricBucketPoint[]> {
  if (seriesIds.length === 0) return [];
  const table = bucketTable(grain);

  const byBucket = new Map<number, MetricBucketPoint>();
  const bestLastTs = new Map<number, number>();
  for (const part of chunk({ items: seriesIds, size: STORAGE_CHUNK_SIZE })) {
    const where = and(
      inArray(table.seriesId, part),
      gte(table.bucketStart, from),
      lt(table.bucketStart, to),
      isFiniteBucket(table),
    );
    const aggRows = await runner
      .select({
        bucketStart: table.bucketStart,
        count: sql<string>`coalesce(sum(${table.count}), 0)`,
        sum: sql<string>`coalesce(sum(${table.sum}), 0)`,
        min: sql<string | null>`min(${table.min})`,
        max: sql<string | null>`max(${table.max})`,
        deltaSum: sql<string>`coalesce(sum(${table.deltaSum}), 0)`,
      })
      .from(table)
      .where(where)
      .groupBy(table.bucketStart);

    for (const r of aggRows) {
      const key = r.bucketStart.getTime();
      const existing = byBucket.get(key);
      const point: MetricBucketPoint = {
        bucketStart: r.bucketStart,
        count: Number(r.count),
        sum: Number(r.sum),
        min: r.min === null ? null : Number(r.min),
        max: r.max === null ? null : Number(r.max),
        last: null,
        lastTs: null,
        deltaSum: Number(r.deltaSum),
        increase: 0,
        increasePerSecond: 0,
      };
      if (existing) {
        existing.count += point.count;
        existing.sum += point.sum;
        existing.deltaSum += point.deltaSum;
        if (point.min !== null) {
          existing.min =
            existing.min === null ? point.min : Math.min(existing.min, point.min);
        }
        if (point.max !== null) {
          existing.max =
            existing.max === null ? point.max : Math.max(existing.max, point.max);
        }
      } else {
        byBucket.set(key, point);
      }
    }

    // Latest sample per bucket across this chunk (DISTINCT ON bucket, newest ts).
    const lastRows = await runner
      .selectDistinctOn([table.bucketStart], {
        bucketStart: table.bucketStart,
        last: table.last,
        lastTs: table.lastTs,
      })
      .from(table)
      .where(where)
      .orderBy(asc(table.bucketStart), desc(table.lastTs));
    for (const r of lastRows) {
      const key = r.bucketStart.getTime();
      const tsMs = r.lastTs.getTime();
      if (tsMs >= (bestLastTs.get(key) ?? -Infinity)) {
        bestLastTs.set(key, tsMs);
        const point = byBucket.get(key);
        if (point) {
          point.last = r.last;
          point.lastTs = r.lastTs;
        }
      }
    }

    // Per-series counter increase, summed per bucket (see `readSeriesIncreases`).
    for (const r of await readSeriesIncreases({
      runner,
      seriesIds: part,
      from,
      to,
      grain,
      pointGrain,
    })) {
      const point = byBucket.get(r.bucketStart.getTime());
      if (!point) continue;
      point.increase += r.increase;
      point.increasePerSecond = (point.increasePerSecond ?? 0) + r.increasePerSecond;
    }
  }

  return [...byBucket.values()].toSorted(
    (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
  );
}

/** What one series added up to over a window, to compare label values by. */
export interface SeriesTotals {
  count: number;
  sum: number;
  min: number;
  max: number;
  deltaSum: number;
  increase: number;
}

/**
 * Totals per series over `[from, to)` at one tier, one row per series with data.
 * Set-based, so ranking the values of a label costs two queries per chunk of
 * series and never one per value.
 */
export async function readSeriesTotals({
  runner,
  seriesIds,
  from,
  to,
  grain,
}: {
  runner: Runner;
  seriesIds: string[];
  from: Date;
  to: Date;
  grain: BucketGrain;
}): Promise<Map<string, SeriesTotals>> {
  const table = bucketTable(grain);
  const out = new Map<string, SeriesTotals>();
  for (const part of chunk({ items: seriesIds, size: STORAGE_CHUNK_SIZE })) {
    const rows = await runner
      .select({
        seriesId: table.seriesId,
        count: sql<string>`coalesce(sum(${table.count}), 0)`,
        sum: sql<string>`coalesce(sum(${table.sum}), 0)`,
        min: sql<string>`min(${table.min})`,
        max: sql<string>`max(${table.max})`,
        deltaSum: sql<string>`coalesce(sum(${table.deltaSum}), 0)`,
      })
      .from(table)
      .where(
        and(
          inArray(table.seriesId, part),
          gte(table.bucketStart, from),
          lt(table.bucketStart, to),
          isFiniteBucket(table),
        ),
      )
      .groupBy(table.seriesId);
    for (const r of rows) {
      out.set(r.seriesId, {
        count: Number(r.count),
        sum: Number(r.sum),
        min: Number(r.min),
        max: Number(r.max),
        deltaSum: Number(r.deltaSum),
        increase: 0,
      });
    }
    const perSeries = perSeriesIncreases({
      runner,
      seriesIds: part,
      from,
      to,
      grain,
      pointGrain: grain,
    });
    const increases = await runner
      .select({
        seriesId: perSeries.seriesId,
        increase: sql<string>`coalesce(sum(${perSeries.increase}), 0)`,
      })
      .from(perSeries)
      .groupBy(perSeries.seriesId);
    for (const r of increases) {
      const totals = out.get(r.seriesId);
      if (totals) totals.increase = Number(r.increase);
    }
  }
  return out;
}

/** Add up the totals of two tiers. Pure. */
export function mergeSeriesTotals({
  a,
  b,
}: {
  a: ReadonlyMap<string, SeriesTotals>;
  b: ReadonlyMap<string, SeriesTotals>;
}): Map<string, SeriesTotals> {
  const out = new Map(a);
  for (const [id, right] of b) {
    const left = out.get(id);
    out.set(
      id,
      left === undefined
        ? right
        : {
            count: left.count + right.count,
            sum: left.sum + right.sum,
            min: Math.min(left.min, right.min),
            max: Math.max(left.max, right.max),
            deltaSum: left.deltaSum + right.deltaSum,
            increase: left.increase + right.increase,
          },
    );
  }
  return out;
}
