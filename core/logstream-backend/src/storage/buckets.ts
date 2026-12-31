import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { and, eq, gte, lt, asc, inArray, sql } from "drizzle-orm";
import type {
  SeverityBand,
  SeverityBucketPoint,
  PatternBucketPoint,
  BucketGrain,
  StreamSeverityTotals,
} from "@checkstack/logstream-common";
import { SEVERITY_BANDS } from "@checkstack/logstream-common";
import * as schema from "../schema";
import {
  logSeverityBuckets,
  logPatternBuckets,
  logSeverityHourly,
  logPatternHourly,
  logPatterns,
} from "../schema";
import { chunk, floorToHour, STORAGE_CHUNK_SIZE } from "./time";

type Runner = ScopedQueryRunner<typeof schema>;

export interface SeverityBucketDelta {
  streamId: string;
  bucketStart: Date;
  band: SeverityBand;
  count: number;
  /**
   * The subset of `count` whose lines matched a pattern MUTED at ingest time.
   * Omitted = 0 (nothing muted).
   */
  mutedCount?: number;
}

export interface PatternBucketDelta {
  streamId: string;
  bucketStart: Date;
  patternId: string;
  count: number;
}

/** An upsertable pattern row; `totalCount`/`severityMax` are folded on conflict. */
export type PatternUpsert = typeof logPatterns.$inferInsert;

/**
 * Accumulate severity minute-bucket counts:
 * `INSERT ... ON CONFLICT (streamId, bucketStart, band) DO UPDATE SET
 *  count = count + excluded.count`. Multi-row, chunked; run inside the flush tx.
 */
export async function upsertSeverityBuckets({
  runner,
  deltas,
}: {
  runner: Runner;
  deltas: SeverityBucketDelta[];
}): Promise<void> {
  if (deltas.length === 0) return;
  for (const part of chunk({ items: deltas, size: STORAGE_CHUNK_SIZE })) {
    await runner
      .insert(logSeverityBuckets)
      .values(part)
      .onConflictDoUpdate({
        target: [
          logSeverityBuckets.streamId,
          logSeverityBuckets.bucketStart,
          logSeverityBuckets.band,
        ],
        set: {
          count: sql`${logSeverityBuckets.count} + excluded."count"`,
          mutedCount: sql`${logSeverityBuckets.mutedCount} + excluded."muted_count"`,
        },
      });
  }
}

/** Same accumulation for pattern minute-buckets. */
export async function upsertPatternBuckets({
  runner,
  deltas,
}: {
  runner: Runner;
  deltas: PatternBucketDelta[];
}): Promise<void> {
  if (deltas.length === 0) return;
  for (const part of chunk({ items: deltas, size: STORAGE_CHUNK_SIZE })) {
    await runner
      .insert(logPatternBuckets)
      .values(part)
      .onConflictDoUpdate({
        target: [
          logPatternBuckets.streamId,
          logPatternBuckets.bucketStart,
          logPatternBuckets.patternId,
        ],
        set: {
          count: sql`${logPatternBuckets.count} + excluded."count"`,
        },
      });
  }
}

/**
 * Upsert Drain pattern rows. Each row's `totalCount` is treated as this flush's
 * DELTA: on conflict it is ADDED to the stored total, `lastSeenAt`/`severityMax`
 * advance monotonically, and the template/sample are refreshed. New rows insert
 * as-is.
 */
export async function upsertPatterns({
  runner,
  patterns,
}: {
  runner: Runner;
  patterns: PatternUpsert[];
}): Promise<void> {
  if (patterns.length === 0) return;
  for (const part of chunk({ items: patterns, size: STORAGE_CHUNK_SIZE })) {
    await runner
      .insert(logPatterns)
      .values(part)
      .onConflictDoUpdate({
        target: [logPatterns.id],
        set: {
          template: sql`excluded.template`,
          tokenCount: sql`excluded.token_count`,
          sampleBody: sql`excluded.sample_body`,
          // A pattern created by hand was never seen yet: its first match is
          // its first sighting.
          firstSeenAt: sql`case when ${logPatterns.totalCount} = 0 then excluded.first_seen_at else ${logPatterns.firstSeenAt} end`,
          lastSeenAt: sql`greatest(${logPatterns.lastSeenAt}, excluded.last_seen_at)`,
          totalCount: sql`${logPatterns.totalCount} + excluded.total_count`,
          severityMax: sql`greatest(${logPatterns.severityMax}, excluded.severity_max)`,
        },
      });
  }
}

function severityTable(grain: BucketGrain) {
  return grain === "hour" ? logSeverityHourly : logSeverityBuckets;
}

function patternTable(grain: BucketGrain) {
  return grain === "hour" ? logPatternHourly : logPatternBuckets;
}

/**
 * Read severity buckets for `[from, to)` at a single tier, ascending by bucket.
 * Chart consumers merge the minute and hour tiers themselves via
 * {@link BucketGrain}.
 */
export async function readSeverityBuckets({
  runner,
  streamId,
  from,
  to,
  grain,
}: {
  runner: Runner;
  streamId: string;
  from: Date;
  to: Date;
  grain: BucketGrain;
}): Promise<SeverityBucketPoint[]> {
  const table = severityTable(grain);
  const rows = await runner
    .select({
      bucketStart: table.bucketStart,
      band: table.band,
      count: table.count,
    })
    .from(table)
    .where(
      and(
        eq(table.streamId, streamId),
        gte(table.bucketStart, from),
        lt(table.bucketStart, to),
      ),
    )
    .orderBy(asc(table.bucketStart));
  return rows.map((r) => ({
    bucketStart: r.bucketStart,
    band: r.band,
    count: Number(r.count),
  }));
}

/**
 * Read severity buckets for `[from, to)` at a single tier summed over MANY
 * streams in ONE grouped query (`stream_id = ANY(...)`, grouped by bucket and
 * band), ascending by bucket. The multi-stream Signals read uses it so the
 * query count does not grow with the number of streams.
 */
export async function readSeverityBucketsForStreams({
  runner,
  streamIds,
  from,
  to,
  grain,
}: {
  runner: Runner;
  streamIds: string[];
  from: Date;
  to: Date;
  grain: BucketGrain;
}): Promise<SeverityBucketPoint[]> {
  if (streamIds.length === 0) return [];
  const table = severityTable(grain);
  const rows = await runner
    .select({
      bucketStart: table.bucketStart,
      band: table.band,
      total: sql<string>`sum(${table.count})`,
    })
    .from(table)
    .where(
      and(
        inArray(table.streamId, streamIds),
        gte(table.bucketStart, from),
        lt(table.bucketStart, to),
      ),
    )
    .groupBy(table.bucketStart, table.band)
    .orderBy(asc(table.bucketStart));
  return rows.map((r) => ({
    bucketStart: r.bucketStart,
    band: r.band,
    count: Number(r.total),
  }));
}

/** Read pattern buckets for `[from, to)` at a single tier, ascending by bucket. */
export async function readPatternBuckets({
  runner,
  streamId,
  from,
  to,
  grain,
}: {
  runner: Runner;
  streamId: string;
  from: Date;
  to: Date;
  grain: BucketGrain;
}): Promise<PatternBucketPoint[]> {
  const table = patternTable(grain);
  const rows = await runner
    .select({
      bucketStart: table.bucketStart,
      patternId: table.patternId,
      count: table.count,
    })
    .from(table)
    .where(
      and(
        eq(table.streamId, streamId),
        gte(table.bucketStart, from),
        lt(table.bucketStart, to),
      ),
    )
    .orderBy(asc(table.bucketStart));
  return rows.map((r) => ({
    bucketStart: r.bucketStart,
    patternId: r.patternId,
    count: Number(r.count),
  }));
}

const ZERO_TOTALS: StreamSeverityTotals = {
  trace: 0,
  debug: 0,
  info: 0,
  warn: 0,
  error: 0,
  fatal: 0,
};

/**
 * Sum per-band counts over `[from, to)` at a single tier - the windowed metric
 * the health collector and the overview page read. Returns all six bands,
 * zero-filled. (Cross-tier windows are composed by the caller summing both
 * tiers over their respective sub-ranges.)
 *
 * `excludeMuted` subtracts the lines that matched a muted pattern at ingest
 * time - set it on every ALERTING read (health collector, spike detection) and
 * leave it off for VOLUME reads (overview, charts), which count every line.
 */
export async function sumSeverityBands({
  runner,
  streamId,
  from,
  to,
  grain,
  excludeMuted = false,
}: {
  runner: Runner;
  streamId: string;
  from: Date;
  to: Date;
  grain: BucketGrain;
  excludeMuted?: boolean;
}): Promise<StreamSeverityTotals> {
  const table = severityTable(grain);
  const total = excludeMuted
    ? sql<string>`sum(${table.count} - ${table.mutedCount})`
    : sql<string>`sum(${table.count})`;
  const rows = await runner
    .select({
      band: table.band,
      total,
    })
    .from(table)
    .where(
      and(
        eq(table.streamId, streamId),
        gte(table.bucketStart, from),
        lt(table.bucketStart, to),
      ),
    )
    .groupBy(table.band);
  const totals: StreamSeverityTotals = { ...ZERO_TOTALS };
  for (const row of rows) {
    if (SEVERITY_BANDS.includes(row.band)) {
      totals[row.band] = Number(row.total ?? 0);
    }
  }
  return totals;
}

/** Log lines of one stream over a window: all lines and the error/fatal ones. */
export interface StreamLineCount {
  streamId: string;
  total: number;
  problems: number;
}

/**
 * Count the log lines of MANY streams over `[from, to)` from the severity
 * buckets: ONE grouped query per tier (`stream_id = ANY(...)`, grouped by
 * stream), never one per stream. The retention job rolls minute rows into the
 * hourly tier and deletes them, so a line lives in exactly one tier and the two
 * sums never double count. The hourly tier is read from the hour containing
 * `from`, so the first partial hour of a long window counts whole (the window
 * edge is hour-granular once minute rows have rolled up).
 */
export async function countLinesForStreams({
  runner,
  streamIds,
  from,
  to,
}: {
  runner: Runner;
  streamIds: string[];
  from: Date;
  to: Date;
}): Promise<StreamLineCount[]> {
  if (streamIds.length === 0) return [];
  const read = async (grain: BucketGrain) => {
    const table = severityTable(grain);
    const rows = await runner
      .select({
        streamId: table.streamId,
        total: sql<string>`sum(${table.count})`,
        problems: sql<string>`coalesce(sum(${table.count}) filter (where ${table.band} in ('error', 'fatal')), 0)`,
      })
      .from(table)
      .where(
        and(
          inArray(table.streamId, streamIds),
          gte(table.bucketStart, grain === "hour" ? floorToHour(from) : from),
          lt(table.bucketStart, to),
        ),
      )
      .groupBy(table.streamId);
    return rows.map((row) => ({
      streamId: row.streamId,
      total: Number(row.total ?? 0),
      problems: Number(row.problems ?? 0),
    }));
  };
  // Sequential: one pg client per transaction / runner.
  const minute = await read("minute");
  const hour = await read("hour");
  return mergeLineCounts([minute, hour]);
}

/** Sum per-tier line counts into one entry per stream (stable stream order). */
export function mergeLineCounts(
  parts: readonly (readonly StreamLineCount[])[],
): StreamLineCount[] {
  const merged = new Map<string, StreamLineCount>();
  for (const part of parts) {
    for (const entry of part) {
      const existing = merged.get(entry.streamId);
      if (existing) {
        existing.total += entry.total;
        existing.problems += entry.problems;
      } else {
        merged.set(entry.streamId, { ...entry });
      }
    }
  }
  return [...merged.values()].toSorted((a, b) =>
    a.streamId.localeCompare(b.streamId),
  );
}
