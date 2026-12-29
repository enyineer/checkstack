/**
 * Read side of the `metric-window` collector. Every method is a cheap, indexed
 * read over the pre-aggregated buckets / registry rows - the evaluation tick
 * NEVER scans raw datapoints. Query FAILURES propagate as thrown errors so the
 * collector maps them to a transport error (per the collector rule); an empty
 * result is a metric (zero), never an error.
 */

import type { SafeDatabase } from "@checkstack/backend-api";
import { and, eq, sql } from "drizzle-orm";
import {
  MetricStreamConfigSchema,
  type CounterKind,
  type LabelFilter,
  type MetricType,
} from "@checkstack/metricstream-common";
import * as schema from "../schema";
import { metricStreams, metricSeries, metricNames } from "../schema";
import type { Storage } from "../storage";
import type {
  SeriesWindowAggregate,
  SeriesCumulativePoint,
  TierRange,
} from "../storage";
import {
  rollupBoundary,
  partitionWindowAtBoundary,
  combineWindowAggregates,
  countDistinctSeriesWithData,
  floorToHour,
} from "../storage";

/**
 * Upper bound on the concrete series one collector selection resolves. A
 * `(metricName, labelFilters)` selection that fans out past this is pathological
 * (an unfiltered high-cardinality metric); we cap the id set so a single
 * evaluation can never load an unbounded working set. The storage aggregate
 * helpers chunk the id list internally.
 */
export const MAX_SELECTED_SERIES = 20_000;

/** Minimal stream identity a reader is bound to (loaded once at connect). */
export interface StreamHandle {
  streamId: string;
  streamCreatedAt: Date;
  /**
   * The stream's `minuteRetentionHours` policy - the age past which minute
   * buckets are rolled up to hourly. Drives the reader's tier stitching so a
   * window wider than this reads the hourly tier for its older part instead of
   * silently under-reporting.
   */
  minuteRetentionHours: number;
}

/** The concrete series a `(metricName, labelFilters)` selection resolves to. */
export interface MetricSelection {
  seriesIds: string[];
  /** The metric's type from the name registry (drives counter rate math). */
  metricType: MetricType | null;
  /** The metric's counter flavor from the name registry (cumulative/delta). */
  counterKind: CounterKind | null;
  /**
   * The most recent `lastSeenAt` across the selected series, or null when the
   * selection matched no series. Drives `secondsSinceLastSample` (the collector
   * falls back to stream age when null).
   */
  lastSampleAt: Date | null;
  /**
   * Each selected series' labels, in `seriesIds` order. Only loaded when the
   * caller asks (`withLabels`), i.e. for a `groupBy` ratio; absent otherwise.
   */
  seriesLabels?: Array<Record<string, string>>;
}

/** Windowed reads used by the metric-window collector, bound to one stream. */
export interface MetricStreamHealthReader {
  readonly streamId: string;
  readonly streamCreatedAt: Date;
  /** Resolve the series (and metric metadata) a collector selection matches. */
  resolveSelection(args: {
    metricName: string;
    labelFilters: LabelFilter[];
    /** Also return each series' labels (`seriesLabels`). */
    withLabels?: boolean;
  }): Promise<MetricSelection>;
  /**
   * Windowed aggregate over a set of series (zero-filled). Reads the minute tier
   * for the part of the window within `minuteRetentionHours` and the hourly tier
   * for the older part, folding both - so a window wider than minute retention is
   * fully covered, not silently truncated.
   */
  readWindowAggregate(args: {
    seriesIds: string[];
    from: Date;
    to: Date;
  }): Promise<SeriesWindowAggregate>;
  /**
   * One windowed aggregate PER SERIES (stitched across tiers like
   * `readWindowAggregate`), so a caller can regroup series in memory without a
   * query per group. Series with no data in the window are absent.
   */
  readPerSeriesWindowAggregates(args: {
    seriesIds: string[];
    from: Date;
    to: Date;
  }): Promise<Map<string, SeriesWindowAggregate>>;
  /**
   * Per-(series, bucket) cumulative `last` values for read-time counter rate,
   * stitched across tiers (hourly for the coarse part, minute for the fine part)
   * so successive-diff rate math stays contiguous across the rollup boundary.
   * Each series starts with its last point BEFORE `from`, when it has one.
   */
  readCumulativePoints(args: {
    seriesIds: string[];
    from: Date;
    to: Date;
  }): Promise<SeriesCumulativePoint[]>;
}

/**
 * Load a stream's identity, or `null` when the stream row no longer exists.
 * The strategy uses `null` as the "connection failure" signal (a config error:
 * the referenced stream was deleted).
 */
export async function loadStreamHandle({
  db,
  streamId,
}: {
  db: SafeDatabase<typeof schema>;
  streamId: string;
}): Promise<StreamHandle | null> {
  const [row] = await db
    .select({
      id: metricStreams.id,
      createdAt: metricStreams.createdAt,
      config: metricStreams.config,
    })
    .from(metricStreams)
    .where(eq(metricStreams.id, streamId))
    .limit(1);
  if (!row) return null;
  const config = MetricStreamConfigSchema.parse(row.config ?? {});
  return {
    streamId: row.id,
    streamCreatedAt: row.createdAt,
    minuteRetentionHours: config.minuteRetentionHours,
  };
}

/**
 * A metric's type from a stream's name registry (single indexed PK lookup), or
 * `null` when the stream has not seen the metric. Backs the collector's
 * semantic config validation (`increase` on a gauge is rejected).
 */
export async function loadMetricType({
  db,
  streamId,
  metricName,
}: {
  db: SafeDatabase<typeof schema>;
  streamId: string;
  metricName: string;
}): Promise<MetricType | null> {
  if (metricName.length === 0) return null;
  const [row] = await db
    .select({ type: metricNames.type })
    .from(metricNames)
    .where(
      and(eq(metricNames.streamId, streamId), eq(metricNames.name, metricName)),
    )
    .limit(1);
  return row?.type ?? null;
}

/**
 * Build the JSONB-containment object for a set of exact-match label filters.
 * A series matches when it carries EVERY `key=value` pair (extra labels are
 * ignored - Postgres `@>` is subset containment). Duplicate keys collapse to
 * the last value (an impossible dual-value filter then matches nothing, which
 * is the correct exact-match semantics).
 */
export function labelFilterContainment(
  labelFilters: LabelFilter[],
): Record<string, string> {
  const obj: Record<string, string> = {};
  for (const { key, value } of labelFilters) obj[key] = value;
  return obj;
}

/** A zero-filled window aggregate (a window that matched no buckets). */
const EMPTY_WINDOW_AGGREGATE: SeriesWindowAggregate = {
  sampleCount: 0,
  sum: 0,
  min: null,
  max: null,
  last: null,
  lastTs: null,
  deltaSum: 0,
  seriesCount: 0,
};

/** Build the DB-backed reader for one stream. */
export function createDbReader({
  db,
  storage,
  handle,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  handle: StreamHandle;
  /** Injectable clock so the tier boundary is deterministic in tests. */
  now?: () => Date;
}): MetricStreamHealthReader {
  const { streamId, streamCreatedAt, minuteRetentionHours } = handle;

  return {
    streamId,
    streamCreatedAt,

    async resolveSelection({ metricName, labelFilters, withLabels = false }) {
      // Metric metadata (type + counter flavor) from the name registry - a
      // single indexed PK lookup, never a series scan.
      const [nameRow] = await db
        .select({
          type: metricNames.type,
          counterKind: metricNames.counterKind,
        })
        .from(metricNames)
        .where(
          and(
            eq(metricNames.streamId, streamId),
            eq(metricNames.name, metricName),
          ),
        )
        .limit(1);

      const conditions = [
        eq(metricSeries.streamId, streamId),
        eq(metricSeries.name, metricName),
      ];
      if (labelFilters.length > 0) {
        const containment = labelFilterContainment(labelFilters);
        conditions.push(
          sql`${metricSeries.labels} @> ${JSON.stringify(containment)}::jsonb`,
        );
      }
      const rows = await db
        .select({
          id: metricSeries.id,
          lastSeenAt: metricSeries.lastSeenAt,
          // Labels only for groupBy: avoid shipping jsonb on every plain run.
          labels: withLabels ? metricSeries.labels : sql<null>`null`,
        })
        .from(metricSeries)
        .where(and(...conditions))
        .limit(MAX_SELECTED_SERIES);

      let lastSampleAt: Date | null = null;
      for (const row of rows) {
        if (lastSampleAt === null || row.lastSeenAt > lastSampleAt) {
          lastSampleAt = row.lastSeenAt;
        }
      }

      return {
        seriesIds: rows.map((r) => r.id),
        metricType: nameRow?.type ?? null,
        counterKind: nameRow?.counterKind ?? null,
        lastSampleAt,
        ...(withLabels
          ? { seriesLabels: rows.map((r) => r.labels ?? {}) }
          : {}),
      };
    },

    async readPerSeriesWindowAggregates({ seriesIds, from, to }) {
      // Same tier stitching as readWindowAggregate: minute tier for the fine
      // part, hourly tier for the coarse part, folded PER SERIES.
      const boundary = rollupBoundary({ now: now(), minuteRetentionHours });
      const { coarse, fine } = partitionWindowAtBoundary({ from, to, boundary });
      const [coarseMap, fineMap] = await Promise.all([
        coarse
          ? storage.readPerSeriesWindowAggregates({
              runner: db,
              seriesIds,
              from: coarse.from,
              to: coarse.to,
              grain: "hour",
            })
          : new Map<string, SeriesWindowAggregate>(),
        fine
          ? storage.readPerSeriesWindowAggregates({
              runner: db,
              seriesIds,
              from: fine.from,
              to: fine.to,
              grain: "minute",
            })
          : new Map<string, SeriesWindowAggregate>(),
      ]);
      if (coarseMap.size === 0) return fineMap;
      if (fineMap.size === 0) return coarseMap;
      const merged = new Map<string, SeriesWindowAggregate>();
      for (const id of new Set([...coarseMap.keys(), ...fineMap.keys()])) {
        const parts = [coarseMap.get(id), fineMap.get(id)].filter(
          (part): part is SeriesWindowAggregate => part !== undefined,
        );
        merged.set(id, combineWindowAggregates({ parts, seriesCount: 1 }));
      }
      return merged;
    },

    async readWindowAggregate({ seriesIds, from, to }) {
      // TIER STITCHING: the window's part younger than the rollup boundary is
      // still in the minute tier; the part older than it has been rolled up to
      // hourly. A window WIDER than `minuteRetentionHours` (e.g. a 24h window on
      // a stream that keeps only 6h of minutes) must read BOTH tiers, or every
      // field silently under-reports the older part. We split at the boundary and
      // read the minute tier for the fine part and the hourly tier for the coarse
      // part, then fold. A read REJECTION propagates as a transport failure.
      const boundary = rollupBoundary({ now: now(), minuteRetentionHours });
      const { coarse, fine } = partitionWindowAtBoundary({ from, to, boundary });

      const [coarseAgg, fineAgg] = await Promise.all([
        coarse
          ? storage.readWindowAggregate({
              runner: db,
              seriesIds,
              from: coarse.from,
              to: coarse.to,
              grain: "hour",
            })
          : null,
        fine
          ? storage.readWindowAggregate({
              runner: db,
              seriesIds,
              from: fine.from,
              to: fine.to,
              grain: "minute",
            })
          : null,
      ]);

      const parts: SeriesWindowAggregate[] = [];
      const ranges: TierRange[] = [];
      if (coarseAgg) {
        parts.push(coarseAgg);
        if (coarse) ranges.push({ grain: "hour", ...coarse });
      }
      if (fineAgg) {
        parts.push(fineAgg);
        if (fine) ranges.push({ grain: "minute", ...fine });
      }
      // One tier (the common case: window inside minute retention) needs no fold
      // and its `seriesCount` is already exact.
      if (parts.length <= 1) {
        return parts[0] ?? EMPTY_WINDOW_AGGREGATE;
      }
      // Both tiers contributed: fold, and recompute `seriesCount` as the DISTINCT
      // union across tiers (a continuously-reporting series is in both, so summing
      // the per-tier counts would double it).
      const seriesCount = await countDistinctSeriesWithData({
        runner: db,
        seriesIds,
        ranges,
      });
      return combineWindowAggregates({ parts, seriesCount });
    },

    async readCumulativePoints({ seriesIds, from, to }) {
      // Cross-tier as above: the coarse part from the hourly tier, the fine part
      // from the minute tier. The hour that contains `from` belongs to the coarse
      // part, or the baseline would end before it.
      const boundary = rollupBoundary({ now: now(), minuteRetentionHours });
      const { coarse, fine } = partitionWindowAtBoundary({
        from: from < boundary ? floorToHour(from) : from,
        to,
        boundary,
      });

      const [baselines, coarsePoints, finePoints] = await Promise.all([
        storage.readCumulativeBaselines({
          runner: db,
          seriesIds,
          before: coarse?.from ?? from,
        }),
        coarse
          ? storage.readCumulativePoints({
              runner: db,
              seriesIds,
              from: coarse.from,
              to: coarse.to,
              grain: "hour",
            })
          : [],
        fine
          ? storage.readCumulativePoints({
              runner: db,
              seriesIds,
              from: fine.from,
              to: fine.to,
              grain: "minute",
            })
          : [],
      ]);
      // By time of the sample: buckets of two tiers can start at the same time.
      return [...baselines, ...coarsePoints, ...finePoints].toSorted((a, b) => {
        if (a.seriesId !== b.seriesId) {
          return a.seriesId < b.seriesId ? -1 : 1;
        }
        return a.lastTs.getTime() - b.lastTs.getTime();
      });
    },
  };
}
