import { and, asc, ilike, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import type { StreamMetricName } from "@checkstack/metricstream-common";
import {
  resolveStreamScopeCandidates,
  type ScopedStream,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";
import type * as schema from "../schema";
import { metricNames, metricStreams, metricStreamSystemLinks } from "../schema";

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
}

/** Escape LIKE metacharacters so a name filter matches literally. */
function escapeLike(text: string): string {
  return text.replaceAll(/[\\%_]/g, (c) => `\\${c}`);
}

export function createMetricMultiStreamReads({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): MetricMultiStreamReads {
  return {
    async resolveStreamScope(scope) {
      const streams = await db
        .select({ id: metricStreams.id, name: metricStreams.name })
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

    async listMetricNamesInStreams({ streamIds, query, limit }) {
      if (streamIds.length === 0) return [];
      // The `(stream_id, name)` primary key serves `stream_id = ANY(...)`.
      const conditions = [inArray(metricNames.streamId, streamIds)];
      if (query) {
        conditions.push(ilike(metricNames.name, `%${escapeLike(query)}%`));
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
