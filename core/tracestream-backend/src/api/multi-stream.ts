import type {
  ScopedTraceService,
  SearchTracesAcrossStreams,
  StreamTraceSummary,
  MultiStreamTraceCursor,
  TraceServiceInfo,
} from "@checkstack/tracestream-common";
import {
  resolveStreamScopeCandidates,
  type ScopedStream,
  type StreamScopeInput,
} from "@checkstack/telemetry-common";
import type { Storage } from "../storage";

/**
 * Multi-stream reads behind the Signals explorer's Traces tab. Authorization is
 * NOT done here: the router narrows the scope to readable streams first
 * (`authorizeStreamScope`) and passes only the authorized `streamIds`.
 */
export interface TraceMultiStreamReads {
  /** Existing streams a scope resolves to, ordered by name. */
  resolveStreamScope(scope: StreamScopeInput): Promise<ScopedStream[]>;
  searchTracesInStreams(
    input: Omit<SearchTracesAcrossStreams, "streamIds" | "systemIds"> & {
      streamIds: string[];
    },
  ): Promise<{
    traces: StreamTraceSummary[];
    nextCursor: MultiStreamTraceCursor | null;
  }>;
  listServicesInStreams(input: {
    streamIds: string[];
  }): Promise<ScopedTraceService[]>;
  /** Traces started over the window in the given streams, and how many errored. */
  countTracesInStreams(input: {
    streamIds: string[];
    from: Date;
    to: Date;
  }): Promise<{
    total: number;
    problems: number;
    byStream: { streamId: string; count: number }[];
  }>;
}

/**
 * Merge per-stream service lists into one entry per service name, newest
 * first. Operation counts are summed (an upper bound: the same operation in two
 * streams counts twice), the last-seen time is the newest.
 */
export function mergeServicesAcrossStreams(
  parts: readonly { streamId: string; services: TraceServiceInfo[] }[],
): ScopedTraceService[] {
  const merged = new Map<string, ScopedTraceService>();
  for (const { streamId, services } of parts) {
    for (const service of services) {
      const existing = merged.get(service.serviceName);
      if (existing) {
        existing.operationCount += service.operationCount;
        if (service.lastSeenAt > existing.lastSeenAt) {
          existing.lastSeenAt = service.lastSeenAt;
        }
        if (!existing.streamIds.includes(streamId)) {
          existing.streamIds.push(streamId);
        }
      } else {
        merged.set(service.serviceName, {
          serviceName: service.serviceName,
          operationCount: service.operationCount,
          lastSeenAt: service.lastSeenAt,
          streamIds: [streamId],
        });
      }
    }
  }
  return [...merged.values()].toSorted(
    (a, b) =>
      b.lastSeenAt.getTime() - a.lastSeenAt.getTime() ||
      a.serviceName.localeCompare(b.serviceName),
  );
}

export function createTraceMultiStreamReads({
  storage,
}: {
  storage: Storage;
}): TraceMultiStreamReads {
  return {
    async resolveStreamScope(scope) {
      const streams = await storage.streams.listForScope();
      const systemIds = scope.systemIds ?? [];
      // At most MAX_SCOPE_IDS systems; usually one (a system chip).
      const perSystem = await Promise.all(
        systemIds.map(async (systemId) => {
          const linked = await storage.systemLinks.listStreamsForSystem({
            systemId,
          });
          return linked.map((stream) => ({ streamId: stream.id, systemId }));
        }),
      );
      return resolveStreamScopeCandidates({
        scope,
        streams: streams.toSorted((a, b) => a.name.localeCompare(b.name)),
        links: perSystem.flat(),
      });
    },

    async searchTracesInStreams(input) {
      return storage.summaries.searchSummariesInStreams(input);
    },

    async countTracesInStreams(input) {
      const rows = await storage.summaries.countSummariesInStreams(input);
      return {
        total: rows.reduce((sum, row) => sum + row.total, 0),
        problems: rows.reduce((sum, row) => sum + row.errors, 0),
        byStream: rows
          .filter((row) => row.total > 0)
          .map((row) => ({ streamId: row.streamId, count: row.total })),
      };
    },

    async listServicesInStreams({ streamIds }) {
      // Bounded fan-out (at most MAX_SCOPED_STREAMS) over the per-stream
      // service catalog, which is small per stream.
      const parts = await Promise.all(
        streamIds.map(async (streamId) => ({
          streamId,
          services: await storage.serviceOps.listServices({ streamId }),
        })),
      );
      return mergeServicesAcrossStreams(parts);
    },
  };
}
