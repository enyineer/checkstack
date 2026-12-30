import { and, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import {
  withReadSnapshot,
  type SafeDatabase,
  type ScopedQueryRunner,
  containsPattern,
} from "@checkstack/backend-api";
import {
  normalizeTraceId,
  type LogPattern,
  type SearchEventsAcrossStreams,
  type SearchEventsResult,
  type SeverityBand,
  type SeverityBucketPoint,
  type SeverityBucketsResult,
  type BucketGrain,
} from "@checkstack/logstream-common";
import {
  resolveStreamScopeCandidates,
  type ScopedStream,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";
import { searchLogEventRows } from "./search-rows";
import type * as schema from "../schema";
import { logEvents, logPatterns, logStreams, logStreamSystemLinks } from "../schema";
import { mapPatternRow } from "./patterns";
import {
  rollupBoundary,
  resolveGrain,
  sumSeverityPointsByHour,
} from "./buckets-merge";
import { floorToHour, type Storage } from "../storage";

type Runner = ScopedQueryRunner<typeof schema>;

/**
 * Multi-stream reads behind the Signals explorer. Authorization is NOT done
 * here: the router narrows the scope to readable streams first
 * (`authorizeStreamScope`) and passes only the authorized `streamIds`.
 */
export interface LogMultiStreamReads {
  /** Existing streams a scope resolves to, ordered by name. */
  resolveStreamScope(scope: StreamScopeInput): Promise<ScopedStream[]>;
  /** One keyset page over the given streams, newest first. */
  searchEventsInStreams(
    input: Omit<SearchEventsAcrossStreams, "streamIds" | "systemIds"> & {
      streamIds: string[];
    },
  ): Promise<SearchEventsResult>;
  /** Severity buckets summed over the given streams. */
  getSeverityBucketsInStreams(input: {
    streamIds: string[];
    from: Date;
    to: Date;
    grain?: BucketGrain;
  }): Promise<SeverityBucketsResult>;
  /** Log lines received over the window, summed over the given streams. */
  countLogsInStreams(input: {
    streamIds: string[];
    from: Date;
    to: Date;
  }): Promise<{
    total: number;
    problems: number;
    byStream: { streamId: string; count: number }[];
  }>;
  /** Patterns of the given streams, by volume. */
  listPatternsInStreams(input: {
    streamIds: string[];
    limit: number;
    bands?: SeverityBand[];
  }): Promise<LogPattern[]>;
}

export function createLogMultiStreamReads({
  db,
  storage,
  mapEventRow,
  now,
}: {
  db: SafeDatabase<typeof schema>;
  /** Grouped severity reads (`readSeverityBucketsForStreams`). */
  storage: Pick<
    Storage,
    "readSeverityBucketsForStreams" | "countLinesForStreams"
  >;
  mapEventRow: (
    row: typeof logEvents.$inferSelect,
  ) => SearchEventsResult["events"][number];
  now: () => Date;
}): LogMultiStreamReads {
  return {
    async resolveStreamScope(scope) {
      const streams = await db
        .select({
          id: logStreams.id,
          name: logStreams.name,
          environmentId: logStreams.environmentId,
        })
        .from(logStreams)
        .orderBy(logStreams.name);
      const links =
        scope.systemIds && scope.systemIds.length > 0
          ? await db
              .select({
                streamId: logStreamSystemLinks.streamId,
                systemId: logStreamSystemLinks.systemId,
              })
              .from(logStreamSystemLinks)
              .where(inArray(logStreamSystemLinks.systemId, scope.systemIds))
          : [];
      return resolveStreamScopeCandidates({ scope, streams, links });
    },

    async searchEventsInStreams(input) {
      if (input.streamIds.length === 0) return { events: [], nextCursor: null };
      // `stream_id = ANY(...)` + `ts` bounds ride `log_events_stream_ts_idx`
      // (stream_id, ts desc, id desc) per stream.
      const conditions = [
        inArray(logEvents.streamId, input.streamIds),
        gte(logEvents.ts, input.from),
        lte(logEvents.ts, input.to),
      ];
      if (input.text) {
        conditions.push(
          ilike(logEvents.body, containsPattern(input.text)),
        );
      }
      if (input.severityBands && input.severityBands.length > 0) {
        conditions.push(inArray(logEvents.band, input.severityBands));
      }
      if (input.patternId) conditions.push(eq(logEvents.patternId, input.patternId));
      if (input.traceId !== undefined) {
        const normalized = normalizeTraceId(input.traceId);
        if (normalized === undefined) return { events: [], nextCursor: null };
        conditions.push(eq(logEvents.traceId, normalized));
      }
      if (input.cursor) {
        // Event ids are a global identity, so (ts, id) is a total order
        // across streams too.
        conditions.push(
          or(
            lt(logEvents.ts, input.cursor.ts),
            and(
              eq(logEvents.ts, input.cursor.ts),
              lt(logEvents.id, Number(input.cursor.id)),
            ),
          )!,
        );
      }
      const rows = await searchLogEventRows({
        db,
        conditions,
        limit: input.limit,
      });
      const events = rows.map((row) => mapEventRow(row));
      const last = events.at(-1);
      return {
        events,
        nextCursor:
          events.length === input.limit && last
            ? { ts: last.ts, id: last.id }
            : null,
      };
    },

    async getSeverityBucketsInStreams({ streamIds, from, to, grain }) {
      const streamRows =
        streamIds.length === 0
          ? []
          : await db
              .select({ config: logStreams.config })
              .from(logStreams)
              .where(inArray(logStreams.id, streamIds));
      // The stream that rolls up first decides: its old minutes are gone.
      const minuteRetentionHours = Math.min(
        ...streamRows.map((row) => row.config.minuteRetentionHours),
      );
      const resolved = resolveGrain({
        from,
        to,
        explicit: grain,
        boundary:
          streamRows.length === 0
            ? from
            : rollupBoundary({ now: now(), minuteRetentionHours }),
      });
      if (streamIds.length === 0) return { grain: resolved, points: [] };
      // ONE `stream_id = ANY(...)` query per tier, never one per stream.
      const read = (runner: Runner, tier: BucketGrain, since: Date) =>
        storage.readSeverityBucketsForStreams({
          runner,
          streamIds,
          from: since,
          to,
          grain: tier,
        });
      if (resolved === "minute") {
        const points = await read(db, "minute", from);
        return {
          grain: resolved,
          points: points.toSorted(
            (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
          ),
        };
      }
      const fromHour = floorToHour(from);
      const points = await withReadSnapshot({
        db,
        run: async (tx) => {
          const hour = await read(tx, "hour", fromHour);
          const minute = await read(tx, "minute", fromHour);
          return sumSeverityPointsByHour([...hour, ...minute]);
        },
      });
      return { grain: resolved, points };
    },

    async countLogsInStreams({ streamIds, from, to }) {
      const counts = await withReadSnapshot({
        db,
        run: (tx) =>
          storage.countLinesForStreams({ runner: tx, streamIds, from, to }),
      });
      return {
        total: counts.reduce((sum, c) => sum + c.total, 0),
        problems: counts.reduce((sum, c) => sum + c.problems, 0),
        byStream: counts
          .filter((c) => c.total > 0)
          .map((c) => ({ streamId: c.streamId, count: c.total })),
      };
    },

    async listPatternsInStreams({ streamIds, limit, bands }) {
      if (streamIds.length === 0) return [];
      const conditions = [
        inArray(logPatterns.streamId, streamIds),
        eq(logPatterns.hidden, false),
      ];
      if (bands && bands.length > 0) {
        // Same derivation as `bandFromSeverityNumber` (see `listPatterns`).
        conditions.push(
          inArray(
            sql`
              case
                when ${logPatterns.severityMax} between 1 and 4 then 'trace'
                when ${logPatterns.severityMax} between 5 and 8 then 'debug'
                when ${logPatterns.severityMax} between 13 and 16 then 'warn'
                when ${logPatterns.severityMax} between 17 and 20 then 'error'
                when ${logPatterns.severityMax} between 21 and 24 then 'fatal'
                else 'info' end
            `,
            bands,
          ),
        );
      }
      const rows = await db
        .select()
        .from(logPatterns)
        .where(and(...conditions))
        .orderBy(desc(logPatterns.totalCount))
        .limit(limit);
      const at = now();
      return rows.map((row) => mapPatternRow(row, at));
    },
  };
}
