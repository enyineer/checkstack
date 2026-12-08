import { and, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  normalizeTraceId,
  type GetBuckets,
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
import type * as schema from "../schema";
import { logEvents, logPatterns, logStreams, logStreamSystemLinks } from "../schema";
import { mapPatternRow } from "./patterns";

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
  /** Patterns of the given streams, by volume. */
  listPatternsInStreams(input: {
    streamIds: string[];
    limit: number;
    bands?: SeverityBand[];
  }): Promise<LogPattern[]>;
}

/**
 * Sum per-stream severity points into one series per (bucket, band). Each
 * stream resolves its own grain boundary, but the grain itself depends only on
 * the window, so every stream returns the same grain.
 */
export function sumSeverityPointsAcrossStreams(
  parts: readonly SeverityBucketPoint[][],
): SeverityBucketPoint[] {
  const totals = new Map<string, SeverityBucketPoint>();
  for (const points of parts) {
    for (const point of points) {
      const key = `${point.bucketStart.getTime()}|${point.band}`;
      const existing = totals.get(key);
      if (existing) existing.count += point.count;
      else totals.set(key, { ...point });
    }
  }
  return [...totals.values()].toSorted(
    (a, b) => a.bucketStart.getTime() - b.bucketStart.getTime(),
  );
}

export function createLogMultiStreamReads({
  db,
  getSeverityBuckets,
  mapEventRow,
  escapeLikePattern,
  now,
}: {
  db: SafeDatabase<typeof schema>;
  /** The single-stream bucket read (handles the minute / hour boundary). */
  getSeverityBuckets: (input: GetBuckets) => Promise<SeverityBucketsResult>;
  mapEventRow: (
    row: typeof logEvents.$inferSelect,
  ) => SearchEventsResult["events"][number];
  escapeLikePattern: (text: string) => string;
  now: () => Date;
}): LogMultiStreamReads {
  return {
    async resolveStreamScope(scope) {
      const streams = await db
        .select({ id: logStreams.id, name: logStreams.name })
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
          ilike(logEvents.body, `%${escapeLikePattern(input.text)}%`),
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
      const rows = await db
        .select()
        .from(logEvents)
        .where(and(...conditions))
        .orderBy(desc(logEvents.ts), desc(logEvents.id))
        .limit(input.limit);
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
      if (streamIds.length === 0) {
        return { grain: grain ?? "minute", points: [] };
      }
      // Bounded fan-out (at most MAX_SCOPED_STREAMS): each stream has its own
      // minute-retention boundary, which the single-stream read already
      // handles; the results are summed per (bucket, band).
      const results = await Promise.all(
        streamIds.map((streamId) =>
          getSeverityBuckets({
            streamId,
            from,
            to,
            ...(grain === undefined ? {} : { grain }),
          }),
        ),
      );
      return {
        grain: results[0]?.grain ?? grain ?? "minute",
        points: sumSeverityPointsAcrossStreams(results.map((r) => r.points)),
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
