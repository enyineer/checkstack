import type { ReadScope } from "@checkstack/common";
import {
  emitResourceLifecycle,
  type EmitHookFn,
  type ResourceRegistration,
  type RpcClient,
} from "@checkstack/backend-api";
import { type Logger, unknownName } from "@checkstack/common";
import {
  acceptAnyEnvironment,
  type EnvironmentValidator,
  type TelemetrySourceLifecycle,
} from "@checkstack/telemetry-backend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  tracestreamResourceTypes,
  type CreateTraceStream,
  type UpdateTraceStream,
  type TraceStream,
  type SearchTraces,
  type SearchTracesResult,
  type GetTrace,
  type GetTraceResult,
  type GetOpBuckets,
  type GetOpBucketsResult,
  type ListServices,
  type ListServicesResult,
  type ListOperations,
  type ListOperationsResult,
  type StreamOverview,
  type ListImportantEvents,
  type ListImportantEventsResult,
  type FindTraceById,
  type FindTraceByIdResult,
  type StreamForPicker,
  type ListStreamSummariesResult,
} from "@checkstack/tracestream-common";
import type {
  ListSystemLinks,
  ListSystemLinksResult,
  SetSystemLinks,
  ListStreamsForSystem,
  ListStreamsForSystemResult,
  ListLinkedStreamStatuses,
  ListLinkedStreamStatusesResult,
} from "@checkstack/telemetry-common";
import type { Storage } from "../storage";
import {
  createTraceMultiStreamReads,
  type TraceMultiStreamReads,
} from "./multi-stream";
import { resolveGrain } from "./grain";
import { rollupBoundary } from "../storage";
import { notFound } from "@checkstack/backend-api";

/** Overview / streams-list rollups look back this far. */
const OVERVIEW_WINDOW_MS = 24 * 3_600_000;
/** Dashboard linked-stream signals consider only important events this recent. */
const LINKED_STATUS_WINDOW_MS = 24 * 3_600_000;
/** Slowest-retained quick links surfaced on the overview page. */
const OVERVIEW_SLOWEST_LIMIT = 5;
/** Top services by span volume surfaced on the overview page. */
const OVERVIEW_TOP_SERVICES = 10;

/**
 * The tracestream API service: every contract procedure implemented over the
 * storage PORTS (jobs/ingest/API never see drizzle - USER DIRECTIVE). Stream
 * config merge/defaulting is owned by the `StreamStore` adapter, so the CRUD
 * methods here are thin pass-throughs. Push-token auth is now owned by the
 * telemetry platform (`tracestream.push` source instances), so this service no
 * longer mints/revokes tokens or invalidates ingest-auth caches.
 */
export interface TracestreamService extends TraceMultiStreamReads {
  /**
   * Stream writes record their `core.resource.*` lifecycle event through the
   * SAME transaction as the write (`emitHook` with `tx`), so the event commits
   * or rolls back with it. Side effects outside the database (grant cleanup,
   * link-change announcement, source cascade) run after the commit.
   */
  createStream(
    input: CreateTraceStream,
    options: { emitHook: EmitHookFn },
  ): Promise<TraceStream>;
  updateStream(
    input: { id: string; body: UpdateTraceStream },
    options: { emitHook: EmitHookFn },
  ): Promise<TraceStream>;
  /** `deleted` is false when no such stream existed (nothing to announce). */
  deleteStream(
    input: { id: string },
    options: { emitHook: EmitHookFn },
  ): Promise<{ deleted: boolean }>;
  /** `scope`: the caller's read scope, applied in the query (absent = trusted internal read). */
  listStreams(input?: { scope?: ReadScope }): Promise<{ streams: TraceStream[] }>;
  listStreamSummaries(input?: {
    scope?: ReadScope;
  }): Promise<ListStreamSummariesResult>;
  getStream(input: { id: string }): Promise<TraceStream>;
  /** Streams the caller can read (`scope` from `resolveCallerReadScope`). */
  listStreamsForPicker(input: { scope: ReadScope }): Promise<StreamForPicker[]>;

  searchTraces(input: SearchTraces): Promise<SearchTracesResult>;
  getTrace(input: GetTrace): Promise<GetTraceResult>;
  getOpBuckets(input: GetOpBuckets): Promise<GetOpBucketsResult>;
  listServices(input: ListServices): Promise<ListServicesResult>;
  listOperations(input: ListOperations): Promise<ListOperationsResult>;
  getStreamOverview(input: { streamId: string }): Promise<StreamOverview>;
  listImportantEvents(input: ListImportantEvents): Promise<ListImportantEventsResult>;
  findTraceById(
    input: FindTraceById & { scope?: ReadScope },
  ): Promise<FindTraceByIdResult>;

  listSystemLinks(input: ListSystemLinks): Promise<ListSystemLinksResult>;
  /**
   * Existence gate + current persisted link set for the write path. Throws
   * NOT_FOUND if the stream does not exist, BEFORE any catalog round-trip, so
   * the router can compute the added-diff and readability-check only new ids.
   */
  getSystemLinksForWrite(input: { streamId: string }): Promise<string[]>;
  setSystemLinks(
    input: SetSystemLinks,
    options: { emitHook: EmitHookFn },
  ): Promise<void>;
  /**
   * Drop every link to a deleted catalog system and announce each stream that
   * lost one as an `updated` stream, in the SAME transaction. Returns the ids
   * of the streams whose links were removed.
   */
  removeSystemLinks(
    input: { systemId: string },
    options: { emitHook: EmitHookFn },
  ): Promise<string[]>;
  listStreamsForSystem(
    input: ListStreamsForSystem & { scope?: ReadScope },
  ): Promise<ListStreamsForSystemResult>;
  listLinkedStreamStatuses(
    input: ListLinkedStreamStatuses & { scope?: ReadScope },
  ): Promise<ListLinkedStreamStatusesResult>;
}

export function createTracestreamService({
  storage,
  logger,
  rpcClient,
  sourceLifecycle,
  validateEnvironment = acceptAnyEnvironment,
  onLinksChanged,
  beforeLinksChange,
  now = () => new Date(),
}: {
  storage: Storage;
  logger: Logger;
  /** Platform RPC client for auth grant cleanup on stream delete (optional). */
  rpcClient?: RpcClient;
  /**
   * Telemetry source-lifecycle service. `deleteStream` calls
   * `handleStreamDeleted` best-effort after the stream's own data and grants are
   * gone, so the platform strips the deleted stream's binding from every source
   * and fully deletes sources left binding-less. Optional so lightweight tests
   * can omit it; when absent, `deleteStream` logs a warning and skips the
   * cascade (the stream deletion itself already succeeded).
   */
  sourceLifecycle?: TelemetrySourceLifecycle;
  /**
   * Gate for a stream's `environmentId` on create/update: rejects an id the
   * catalog does not know. Optional so lightweight tests can omit it (any id
   * is then accepted); `registerApi` wires the catalog-backed validator.
   */
  validateEnvironment?: EnvironmentValidator;
  /**
   * Announces a committed change to the stream -> system links (system links
   * edited, a stream deleted) to the team-access inheritance edge.
   */
  onLinksChanged?: () => Promise<void>;
  /**
   * Called before a stream's links are replaced, while the old ones are stored.
   * When it throws, nothing is written: a stream that is private only through
   * its systems must not become visible.
   */
  beforeLinksChange?: ResourceRegistration["beforeLinksChange"];
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
}): TracestreamService {
  /** Never fail a committed write over a cache-invalidation hiccup. */
  async function announceLinksChanged(): Promise<void> {
    try {
      await onLinksChanged?.();
    } catch (error) {
      logger.warn(`tracestream: link-change announcement failed: ${String(error)}`);
    }
  }

  async function getStreamOrThrow(id: string): Promise<TraceStream> {
    const stream = await storage.streams.get({ id });
    if (!stream) {
      throw notFound({ what: "Trace stream" });
    }
    return stream;
  }

  const singleStream: Omit<TracestreamService, keyof TraceMultiStreamReads> = {
    async createStream(input, { emitHook }) {
      await validateEnvironment({ environmentId: input.environmentId });
      return storage.withWriteTransaction(async ({ tx, streams }) => {
        const created = await streams.create({
          name: input.name,
          description: input.description ?? null,
          environmentId: input.environmentId ?? null,
          config: input.config,
        });
        await emitResourceLifecycle({
          emitHook,
          event: "created",
          resourceType: tracestreamResourceTypes.stream,
          ids: [created.id],
          tx,
        });
        return created;
      });
    },

    async updateStream({ id, body }, { emitHook }) {
      await validateEnvironment({ environmentId: body.environmentId });
      return storage.withWriteTransaction(async ({ tx, streams }) => {
        const updated = await streams.update({
          id,
          ...(body.name === undefined ? {} : { name: body.name }),
          ...(body.description === undefined
            ? {}
            : { description: body.description }),
          ...(body.environmentId === undefined
            ? {}
            : { environmentId: body.environmentId }),
          ...(body.config === undefined ? {} : { config: body.config }),
        });
        if (!updated) {
          throw notFound({ what: "Trace stream" });
        }
        await emitResourceLifecycle({
          emitHook,
          event: "updated",
          resourceType: tracestreamResourceTypes.stream,
          ids: [updated.id],
          changedFields: Object.entries(body)
            .filter(([, value]) => value !== undefined)
            .map(([field]) => field),
          tx,
        });
        return updated;
      });
    },

    async deleteStream({ id }, { emitHook }) {
      // The stream ROW, then the data cascade (all stream-scoped tables). Push
      // tokens are no longer tracestream-owned (they live on the telemetry
      // platform's `tracestream.push` source instances), so there is nothing to
      // evict here; the platform invalidates its own ingest-auth caches when a
      // source bound to a deleted stream is disabled/removed.
      // The row delete and its `deleted` event are ONE transaction; only a
      // stream that actually existed is announced.
      const deleted = await storage.withWriteTransaction(
        async ({ tx, streams }) => {
          const removed = await streams.delete({ id });
          if (removed) {
            await emitResourceLifecycle({
              emitHook,
              event: "deleted",
              resourceType: tracestreamResourceTypes.stream,
              ids: [id],
              tx,
            });
          }
          return removed;
        },
      );
      // The data only AFTER the row: its delete waited for flushes in flight
      // (they lock the row), and every later write finds no stream.
      await storage.deleteStreamData({ streamId: id });
      // The stream's links went with it: drop what the inheritance edge derived.
      await announceLinksChanged();
      await deleteStreamGrants({ rpcClient, streamId: id, logger });

      // Cascade the deletion to the telemetry platform: strip this stream's
      // binding from every source and fully delete sources left binding-less.
      // Best-effort for the same reason as the grant cleanup - the stream's own
      // deletion already succeeded.
      await cascadeSourceDeletion({
        sourceLifecycle,
        signal: "traces",
        streamId: id,
        logger,
      });

      return { deleted };
    },

    async listStreams({ scope } = {}) {
      return { streams: await storage.streams.list({ scope }) };
    },

    async listStreamSummaries({ scope } = {}) {
      // ONE set-based batch per rollup (no per-row N+1): the stream list plus
      // three batched, streamId-keyed lookups the ports expose. Only the
      // streams inside the caller's read scope are summarized.
      const streams = await storage.streams.listForPicker({ scope });
      if (streams.length === 0) return { summaries: [] };
      const streamIds = streams.map((s) => s.id);
      const since = new Date(now().getTime() - OVERVIEW_WINDOW_MS);
      const [counts, serviceCounts, lastReceived] = await Promise.all([
        storage.summaries.countsForStreams({ streamIds, since }),
        storage.serviceOps.serviceCountsForStreams({ streamIds }),
        storage.activity.lastReceivedForStreams({ streamIds }),
      ]);
      const countsById = new Map(counts.map((c) => [c.streamId, c]));
      return {
        summaries: streams.map((s) => ({
          id: s.id,
          name: s.name,
          lastReceivedAt: lastReceived.get(s.id) ?? null,
          traces24h: countsById.get(s.id)?.traces24h ?? 0,
          errorTraces24h: countsById.get(s.id)?.errorTraces24h ?? 0,
          serviceCount: serviceCounts.get(s.id) ?? 0,
        })),
      };
    },

    async getStream({ id }) {
      return getStreamOrThrow(id);
    },

    async listStreamsForPicker({ scope }) {
      return storage.streams.listForPicker({ scope });
    },

    async searchTraces(input) {
      return storage.summaries.searchSummaries(input);
    },

    async getTrace({ streamId, traceId }) {
      const summary = await storage.summaries.getSummary({ streamId, traceId });
      if (!summary) {
        throw notFound({ what: "Trace" });
      }
      const { config } = await getStreamOrThrow(streamId);
      const spans = await storage.spans.listSpansForTrace({
        streamId,
        traceId,
        // A full trace still takes its first step and its first failure.
        limit: config.maxSpansPerTrace + 2,
      });
      // The summary counts every step, also those that are not stored any more.
      return spans.length > 0 && summary.spanCount > spans.length
        ? { summary, spans, spanLimit: spans.length }
        : { summary, spans };
    },

    async getOpBuckets(input) {
      const { config } = await getStreamOrThrow(input.streamId);
      const grain = resolveGrain({
        from: input.from,
        to: input.to,
        explicit: input.grain,
        boundary: rollupBoundary({
          now: now(),
          minuteRetentionHours: config.minuteRetentionHours,
        }),
      });
      const buckets = await storage.opBuckets.queryBuckets({
        streamId: input.streamId,
        ...(input.serviceName === undefined ? {} : { serviceName: input.serviceName }),
        ...(input.spanName === undefined ? {} : { spanName: input.spanName }),
        from: input.from,
        to: input.to,
        grain,
      });
      return { grain, buckets };
    },

    async listServices({ streamId }) {
      return { services: await storage.serviceOps.listServices({ streamId }) };
    },

    async listOperations({ streamId, serviceName }) {
      return {
        operations: await storage.serviceOps.listOperations({
          streamId,
          serviceName,
        }),
      };
    },

    async getStreamOverview({ streamId }) {
      const since = new Date(now().getTime() - OVERVIEW_WINDOW_MS);
      const [totals24h, activity, slowestRetained, topServices] =
        await Promise.all([
          storage.summaries.overviewTotals({ streamId, since }),
          storage.activity.read({ streamId }),
          storage.summaries.slowestRetained({
            streamId,
            since,
            limit: OVERVIEW_SLOWEST_LIMIT,
          }),
          storage.opBuckets.topServices({
            streamId,
            since,
            limit: OVERVIEW_TOP_SERVICES,
          }),
        ]);
      return {
        totals24h,
        lastReceivedAt: activity?.lastReceivedAt ?? null,
        droppedSpansCount: activity?.droppedSpansCount ?? 0,
        droppedTracesCount: activity?.droppedTracesCount ?? 0,
        droppedInTransitCount: activity?.droppedInTransitCount ?? 0,
        slowestRetained,
        topServices,
      };
    },

    async listImportantEvents({ streamId, cursor, limit }) {
      // The store fetches limit+1 and returns the keyset `nextCursor` itself.
      return storage.importantEvents.list({
        streamId,
        ...(cursor === undefined ? {} : { cursor }),
        limit,
      });
    },

    async findTraceById({ traceId, scope }) {
      const found = await storage.summaries.findByTraceId({ traceId, scope });
      if (found.length === 0) return { matches: [] };
      // Resolve stream names cheaply from the id+name picker projection.
      const pickers = await storage.streams.listForPicker();
      const nameById = new Map(pickers.map((p) => [p.id, p.name]));
      return {
        matches: found.map((m) => ({
          id: m.streamId,
          streamName: nameById.get(m.streamId) ?? unknownName({ thing: "stream" }),
          summary: m.summary,
        })),
      };
    },

    async listSystemLinks({ streamId }) {
      return {
        systemIds: await storage.systemLinks.listSystemIdsForStream({
          streamId,
        }),
      };
    },

    async getSystemLinksForWrite({ streamId }) {
      // Existence-first: NOT_FOUND here (no catalog round-trip yet), and the
      // persisted set the router diffs against to readability-check only new ids.
      await getStreamOrThrow(streamId);
      return storage.systemLinks.listSystemIdsForStream({ streamId });
    },

    async setSystemLinks({ streamId, systemIds }, { emitHook }) {
      // Pure replace-all persistence. The router guarantees the stream exists
      // (via getSystemLinksForWrite) and that every NEWLY ADDED system is
      // readable by the caller (the injected authorizer) BEFORE calling this.
      // The replacement and the `updated` event (only for a real change) are
      // ONE transaction.
      await beforeLinksChange?.({ id: streamId, parentIds: systemIds });
      await storage.withWriteTransaction(async ({ tx, systemLinks }) => {
        const previous = new Set(
          await systemLinks.listSystemIdsForStream({ streamId }),
        );
        await systemLinks.setSystemLinks({ streamId, systemIds });
        const requested = new Set(systemIds);
        const changed =
          requested.size !== previous.size ||
          [...requested].some((id) => !previous.has(id));
        if (changed) {
          await emitResourceLifecycle({
            emitHook,
            event: "updated",
            resourceType: tracestreamResourceTypes.stream,
            ids: [streamId],
            changedFields: ["systemLinks"],
            tx,
          });
        }
      });
      await announceLinksChanged();
    },

    async removeSystemLinks({ systemId }, { emitHook }) {
      const streamIds = await storage.withWriteTransaction(
        async ({ tx, systemLinks }) => {
          const removed = await systemLinks.removeLinksForSystem({ systemId });
          await emitResourceLifecycle({
            emitHook,
            event: "updated",
            resourceType: tracestreamResourceTypes.stream,
            ids: removed,
            changedFields: ["systemLinks"],
            tx,
          });
          return removed;
        },
      );
      if (streamIds.length > 0) await announceLinksChanged();
      return streamIds;
    },

    async listStreamsForSystem({ systemId, scope }) {
      return {
        streams: await storage.systemLinks.listStreamsForSystem({
          systemId,
          scope,
        }),
      };
    },

    async listLinkedStreamStatuses({ systemIds, scope }) {
      const since = new Date(now().getTime() - LINKED_STATUS_WINDOW_MS);
      return {
        matches: await storage.systemLinks.listLinkedStreamStatuses({
          systemIds,
          since,
          scope,
        }),
      };
    },
  };

  return {
    ...singleStream,
    // Multi-stream reads for the Signals explorer (see ./multi-stream). The
    // router authorizes the stream scope before calling them.
    ...createTraceMultiStreamReads({ storage }),
  };
}

// =============================================================================
// HELPERS
// =============================================================================

/** Remove the deleted stream's ReBAC team grants (best-effort). */
async function deleteStreamGrants({
  rpcClient,
  streamId,
  logger,
}: {
  rpcClient?: RpcClient;
  streamId: string;
  logger: Logger;
}): Promise<void> {
  if (!rpcClient) {
    logger.warn(
      "tracestream: rpcClient not provided; skipped team-grant cleanup for deleted stream (grants may orphan).",
    );
    return;
  }
  try {
    await rpcClient.forPlugin(AuthApi).deleteObjectRelations({
      objectType: tracestreamResourceTypes.stream,
      objectId: streamId,
    });
  } catch (error) {
    logger.warn(
      `tracestream: failed to delete team grants for stream ${streamId}: ${String(error)}`,
    );
  }
}

/**
 * Cascade a stream deletion to the telemetry platform via
 * `handleStreamDeleted`, so every source binding this stream is stripped and
 * sources left binding-less are fully deleted. Best-effort and idempotent: the
 * stream's own deletion already succeeded, so a lifecycle failure is logged
 * rather than rethrown. When no `sourceLifecycle` is wired, the cascade is
 * skipped with a warning.
 */
async function cascadeSourceDeletion({
  sourceLifecycle,
  signal,
  streamId,
  logger,
}: {
  sourceLifecycle?: TelemetrySourceLifecycle;
  signal: "traces";
  streamId: string;
  logger: Logger;
}): Promise<void> {
  if (!sourceLifecycle) {
    logger.warn(
      "tracestream: telemetry source lifecycle not provided; skipped source cascade for deleted stream (bindings may orphan).",
    );
    return;
  }
  try {
    await sourceLifecycle.handleStreamDeleted({ signal, streamId });
  } catch (error) {
    logger.warn(
      `tracestream: failed to cascade telemetry source deletion for stream ${streamId}: ${String(error)}`,
    );
  }
}
