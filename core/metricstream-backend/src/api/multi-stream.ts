import { containsPattern } from "@checkstack/backend-api";
import { and, asc, gte, ilike, inArray, lt, sql, type SQL } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { StreamMetricName } from "@checkstack/metricstream-common";
import {
  resolveStreamScopeCandidates,
  type ScopedStream,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";
import type * as schema from "../schema";
import {
  metricNames,
  metricSeries,
  metricStreams,
  metricStreamSystemLinks,
} from "../schema";

interface CountInStreamsInput {
  streamIds: string[];
  from: Date;
  to: Date;
}

interface StreamCounts {
  total: number;
  byStream: { streamId: string; count: number }[];
}

/**
 * Multi-stream reads behind the Signals explorer's Metrics tab. Authorization
 * is NOT done here: the router narrows the scope to readable streams first
 * (`authorizeStreamScope`) and passes only the authorized `streamIds`.
 */
export interface MetricMultiStreamReads {
  /** Existing streams a scope resolves to, ordered by name. */
  resolveStreamScope(scope: StreamScopeInput): Promise<ScopedStream[]>;
  /** Metric names registered on the given streams, by name. */
  listMetricNamesInStreams(input: {
    streamIds: string[];
    query?: string;
    limit: number;
  }): Promise<StreamMetricName[]>;
  /**
   * Metric names with a series seen over the window (first seen before its end,
   * last seen after its start), counted per stream: the rows the page lists.
   */
  countMetricsInStreams(input: CountInStreamsInput): Promise<StreamCounts>;
  /** The same window, counting every series (one metric name with one label set). */
  countSeriesInStreams(input: CountInStreamsInput): Promise<StreamCounts>;
}

export function createMetricMultiStreamReads({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): MetricMultiStreamReads {
  async function countSeenSeries({
    streamIds,
    from,
    to,
    count,
  }: CountInStreamsInput & { count: SQL<string> }): Promise<StreamCounts> {
    if (streamIds.length === 0) return { total: 0, byStream: [] };
    // ONE grouped query on `metric_series_stream_last_seen_idx`
    // (stream_id, last_seen_at desc): `stream_id = ANY(...)` plus the
    // last-seen lower bound; the first-seen upper bound filters the tail.
    const rows = await db
      .select({
        streamId: metricSeries.streamId,
        count,
      })
      .from(metricSeries)
      .where(
        and(
          inArray(metricSeries.streamId, streamIds),
          gte(metricSeries.lastSeenAt, from),
          lt(metricSeries.firstSeenAt, to),
        ),
      )
      .groupBy(metricSeries.streamId);
    const byStream = rows
      .map((row) => ({ streamId: row.streamId, count: Number(row.count) }))
      .toSorted((a, b) => a.streamId.localeCompare(b.streamId));
    return {
      total: byStream.reduce((sum, row) => sum + row.count, 0),
      byStream,
    };
  }

  return {
    async resolveStreamScope(scope) {
      const streams = await db
        .select({
          id: metricStreams.id,
          name: metricStreams.name,
          environmentId: metricStreams.environmentId,
        })
        .from(metricStreams)
        .orderBy(metricStreams.name);
      const links =
        scope.systemIds && scope.systemIds.length > 0
          ? await db
              .select({
                streamId: metricStreamSystemLinks.streamId,
                systemId: metricStreamSystemLinks.systemId,
              })
              .from(metricStreamSystemLinks)
              .where(inArray(metricStreamSystemLinks.systemId, scope.systemIds))
          : [];
      return resolveStreamScopeCandidates({ scope, streams, links });
    },

    countMetricsInStreams: (input) =>
      countSeenSeries({ ...input, count: sql<string>`count(distinct ${metricSeries.name})` }),

    countSeriesInStreams: (input) =>
      countSeenSeries({ ...input, count: sql<string>`count(*)` }),

    async listMetricNamesInStreams({ streamIds, query, limit }) {
      if (streamIds.length === 0) return [];
      // The `(stream_id, name)` primary key serves `stream_id = ANY(...)`.
      const conditions = [inArray(metricNames.streamId, streamIds)];
      if (query) {
        conditions.push(ilike(metricNames.name, containsPattern(query)));
      }
      const rows = await db
        .select()
        .from(metricNames)
        .where(and(...conditions))
        .orderBy(asc(metricNames.name), asc(metricNames.streamId))
        .limit(limit);
      return rows.map((r) => ({
        streamId: r.streamId,
        name: r.name,
        type: r.type,
        counterKind: r.counterKind,
        unit: r.unit,
        help: r.help,
        seriesCount: Number(r.seriesCount),
        lastSeenAt: r.lastSeenAt,
      }));
    },
  };
}
