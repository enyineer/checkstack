/**
 * Read side of the log-stream health collectors. Every method is a single
 * cheap, indexed read over the pre-aggregated buckets / pattern rows - the
 * evaluation tick NEVER touches raw `log_events` and never does per-line work.
 *
 * A window can reach further back than the per-minute counts are kept, so the
 * bucket reads take both tiers (see {@link readBothTiers}). Query FAILURES propagate as thrown errors so the
 * collector maps them to a transport error (per the collector rule); an empty
 * result is a metric (zero), never an error.
 */

import {
  withReadSnapshot,
  type SafeDatabase,
  type ScopedTransaction,
} from "@checkstack/backend-api";
import { and, eq, gt, gte, lt, sql } from "drizzle-orm";
import {
  SEVERITY_BANDS,
  type StreamSeverityTotals,
  type PatternVariableWindow,
} from "@checkstack/logstream-common";
import * as schema from "../schema";
import {
  logStreams,
  logPatterns,
  logPatternBuckets,
  logPatternHourly,
} from "../schema";
import { floorToHour, type Storage } from "../storage";

/**
 * One pattern's row as the pattern-occurrence collector reports it: its
 * template, when it was last seen and the latest line it matched.
 */
export interface PatternDetail {
  template: string;
  /** When the pattern last matched (its creation time if it never did). */
  lastSeenAt: Date;
  /**
   * The latest matching line (the ingest path refreshes it on every flush,
   * capped at 2 KiB); the template itself for a user pattern never matched.
   */
  sampleBody: string;
  /** Approximate total matches since the pattern exists (0 = never matched). */
  totalCount: number;
}

/** Minimal stream identity a reader is bound to (loaded once at connect). */
export interface StreamHandle {
  streamId: string;
  streamCreatedAt: Date;
}

/**
 * Windowed reads used by the window-metrics and pattern-occurrence collectors.
 * Bound to a single stream. All windows are half-open `[from, to)`. The part
 * that is only kept per hour starts at the full hour before `from`.
 */
export interface LogStreamHealthReader {
  readonly streamId: string;
  readonly streamCreatedAt: Date;
  /**
   * Per-band line counts over the window (zero-filled), EXCLUDING lines that
   * matched a muted pattern at ingest time (this is the alerting read).
   */
  readSeverityTotals(args: { from: Date; to: Date }): Promise<StreamSeverityTotals>;
  /** Distinct templates whose `firstSeenAt` falls inside the window. */
  readNewPatternCount(args: { from: Date; to: Date }): Promise<number>;
  /** Distinct templates with any bucket occurrence inside the window. */
  readDistinctPatternCount(args: { from: Date; to: Date }): Promise<number>;
  /** When the stream last received ANY line, or null if never. */
  readLastReceivedAt(): Promise<Date | null>;
  /** Total occurrences of one pattern over the window. */
  readPatternOccurrence(args: {
    patternId: string;
    from: Date;
    to: Date;
  }): Promise<number>;
  /**
   * One pattern's template, last-seen time and latest matching line, or null
   * if the stream has no such pattern. One primary-key row read.
   */
  readPatternDetail(args: { patternId: string }): Promise<PatternDetail | null>;
  /**
   * Windowed numeric aggregate of one pattern's `<*>` value at `varIndex`.
   * `min`/`max` are null when the window has no numeric samples (the collector
   * maps that to zeroed fields, see {@link buildPatternMetric}).
   */
  readPatternVariableWindow(args: {
    patternId: string;
    varIndex: number;
    from: Date;
    to: Date;
  }): Promise<PatternVariableWindow>;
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
    .select({ id: logStreams.id, createdAt: logStreams.createdAt })
    .from(logStreams)
    .where(eq(logStreams.id, streamId))
    .limit(1);
  if (!row) return null;
  return { streamId: row.id, streamCreatedAt: row.createdAt };
}

/** One bucket tier to read, with the start of the window in it. */
interface TierWindow {
  tx: ScopedTransaction<typeof schema>;
  grain: "minute" | "hour";
  from: Date;
}

/**
 * Read a window from the per-minute buckets and from the hourly ones they are
 * rolled up into. A line is in exactly one of them at any moment, but the
 * rollup moves it while we read, so both reads see one snapshot.
 */
async function readBothTiers<T>({
  db,
  from,
  read,
}: {
  db: SafeDatabase<typeof schema>;
  from: Date;
  read: (tier: TierWindow) => Promise<T>;
}): Promise<[minute: T, hour: T]> {
  return withReadSnapshot({
    db,
    run: async (tx) => {
      return [
        await read({ tx, grain: "minute", from }),
        await read({ tx, grain: "hour", from: floorToHour(from) }),
      ];
    },
  });
}

/** Build the DB-backed reader for one stream. */
export function createDbReader({
  db,
  storage,
  handle,
}: {
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  handle: StreamHandle;
}): LogStreamHealthReader {
  const { streamId, streamCreatedAt } = handle;

  return {
    streamId,
    streamCreatedAt,

    async readSeverityTotals({ from, to }) {
      const [minute, hour] = await readBothTiers({
        db,
        from,
        read: ({ tx, ...tier }) =>
          storage.sumSeverityBands({
            runner: tx,
            streamId,
            to,
            ...tier,
            // Alerting read: muted patterns' lines do not count toward the
            // window's severity metrics / error rate (and so not toward the
            // assertions or anomaly detection built on them).
            excludeMuted: true,
          }),
      });
      const totals = { ...minute };
      for (const band of SEVERITY_BANDS) totals[band] += hour[band];
      return totals;
    },

    async readNewPatternCount({ from, to }) {
      const [row] = await db
        .select({ value: sql<string>`count(*)` })
        .from(logPatterns)
        .where(
          and(
            eq(logPatterns.streamId, streamId),
            // A pattern created by hand has no line until one matches it.
            gt(logPatterns.totalCount, 0),
            gte(logPatterns.firstSeenAt, from),
            lt(logPatterns.firstSeenAt, to),
          ),
        );
      return Number(row?.value ?? 0);
    },

    async readDistinctPatternCount({ from, to }) {
      const [minute, hour] = await readBothTiers({
        db,
        from,
        read: async (tier) => {
          const table =
            tier.grain === "minute" ? logPatternBuckets : logPatternHourly;
          return tier.tx
            .selectDistinct({ patternId: table.patternId })
            .from(table)
            .where(
              and(
                eq(table.streamId, streamId),
                gte(table.bucketStart, tier.from),
                lt(table.bucketStart, to),
              ),
            );
        },
      });
      return new Set([...minute, ...hour].map((row) => row.patternId)).size;
    },

    async readLastReceivedAt() {
      const activity = await storage.readStreamActivity({
        runner: db,
        streamId,
      });
      return activity?.lastReceivedAt ?? null;
    },

    async readPatternOccurrence({ patternId, from, to }) {
      const [minute, hour] = await readBothTiers({
        db,
        from,
        read: async (tier) => {
          const table =
            tier.grain === "minute" ? logPatternBuckets : logPatternHourly;
          const [row] = await tier.tx
            .select({ value: sql<string>`coalesce(sum(${table.count}), 0)` })
            .from(table)
            .where(
              and(
                eq(table.streamId, streamId),
                eq(table.patternId, patternId),
                gte(table.bucketStart, tier.from),
                lt(table.bucketStart, to),
              ),
            );
          return Number(row?.value ?? 0);
        },
      });
      return minute + hour;
    },

    async readPatternDetail({ patternId }) {
      const [row] = await db
        .select({
          template: logPatterns.template,
          lastSeenAt: logPatterns.lastSeenAt,
          sampleBody: logPatterns.sampleBody,
          totalCount: logPatterns.totalCount,
        })
        .from(logPatterns)
        .where(
          and(
            eq(logPatterns.id, patternId),
            eq(logPatterns.streamId, streamId),
          ),
        )
        .limit(1);
      return row ?? null;
    },

    async readPatternVariableWindow({ patternId, varIndex, from, to }) {
      // A read REJECTION propagates as a transport failure; an empty window is a
      // metric (0s).
      const [minute, hour] = await readBothTiers({
        db,
        from,
        read: ({ tx, ...tier }) =>
          storage.readPatternVariableWindow({
            runner: tx,
            streamId,
            patternId,
            varIndex,
            to,
            ...tier,
          }),
      });
      const parts = [minute, hour].filter((part) => part.sampleCount > 0);
      const mins = parts.flatMap(({ min }) => (min === null ? [] : [min]));
      const maxs = parts.flatMap(({ max }) => (max === null ? [] : [max]));
      return {
        sampleCount: minute.sampleCount + hour.sampleCount,
        sum: minute.sum + hour.sum,
        min: mins.length > 0 ? Math.min(...mins) : null,
        max: maxs.length > 0 ? Math.max(...maxs) : null,
      };
    },
  };
}
