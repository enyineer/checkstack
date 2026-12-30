import { mergePartialUpdate } from "@checkstack/common";
import { ORPCError } from "@orpc/server";
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import type {
  SafeDatabase,
  ScopedQueryRunner,
  RpcClient,
  EmitHookFn,
  ResourceRegistration,
} from "@checkstack/backend-api";
import { emitResourceLifecycle, readScopeSql, withScopedTransaction, withReadSnapshot, notFound,
  containsPattern,
} from "@checkstack/backend-api";
import type { ReadScope, Logger } from "@checkstack/common";
import {
  acceptAnyEnvironment,
  type EnvironmentValidator,
  type TelemetrySourceLifecycle,
} from "@checkstack/telemetry-backend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  MAX_CHART_EXEMPLARS,
  MAX_GROUP_BY_VALUES,
  MAX_SELECTED_SERIES,
  MetricStreamConfigSchema,
  metricstreamResourceTypes,
  type MetricStream,
  type CreateMetricStream,
  type UpdateMetricStream,
  type MetricStreamSummary,
  type StreamForPicker,
  type MetricNameInfo,
  type MetricSeriesInfo,
  type ListMetricNames,
  type ListLabelKeys,
  type ListLabelValues,
  type ListMetricSeries,
  type GetMetricBuckets,
  type GetMetricBucketsResult,
  type GetMetricBucketsByLabel,
  type GetMetricBucketsByLabelResult,
  type BucketGrain,
  type LabelFilter,
  type MetricBucketPoint,
  type ListImportantEvents,
  type ListImportantEventsResult,
  type ImportantEvent,
  type StreamOverview,
} from "@checkstack/metricstream-common";
import type {
  ListSystemLinksResult,
  ListStreamsForSystemResult,
  ListLinkedStreamStatusesResult,
} from "@checkstack/telemetry-common";
import * as schema from "../schema";
import {
  metricStreams,
  metricNames,
  metricSeries,
  metricMinuteBuckets,
  metricHourlyBuckets,
  metricImportantEvents,
  metricStreamActivity,
  metricStreamSystemLinks,
} from "../schema";
import type { Storage } from "../storage";
import {
  createMetricMultiStreamReads,
  type MetricMultiStreamReads,
} from "./multi-stream";
import {
  chunk,
  floorToHour,
  rollupBoundary,
  STORAGE_CHUNK_SIZE,
  listMetricNames as listMetricNamesStorage,
} from "../storage";
import {
  createSystemLinkOperations,
  type SystemLinkOperations,
} from "./system-links";
import {
  resolveGrain,
  foldMetricPointsByHour,
  mergeMetricPoints,
  mergeSeriesTotals,
  readBucketPoints,
  readSeriesTotals,
  type SeriesTotals,
} from "./buckets-merge";
import { splitByLabel } from "./label-groups";

/** How many stream-scoped rows to delete per batch in the deleteStream cascade. */
const CASCADE_BATCH = 5000;
/** Top metric names surfaced on the overview page. */
const OVERVIEW_TOP_METRICS = 5;

export interface MetricstreamService extends MetricMultiStreamReads {
  /**
   * Stream writes record their `core.resource.*` lifecycle event through the
   * SAME transaction as the write (`emitHook` with `tx`), so the event commits
   * or rolls back with it. Side effects outside the database (grant cleanup,
   * link-change announcement, source cascade) run after the commit.
   */
  createStream(
    input: CreateMetricStream,
    options: { emitHook: EmitHookFn },
  ): Promise<MetricStream>;
  updateStream(
    input: { id: string; body: UpdateMetricStream },
    options: { emitHook: EmitHookFn },
  ): Promise<MetricStream>;
  /** `deleted` is false when no such stream existed (nothing to announce). */
  deleteStream(
    input: { id: string },
    options: { emitHook: EmitHookFn },
  ): Promise<{ deleted: boolean }>;
  /** `scope`: the caller's read scope, applied in the query (absent = trusted internal read). */
  listStreams(input?: { scope?: ReadScope }): Promise<{ streams: MetricStream[] }>;
  listStreamSummaries(input?: {
    scope?: ReadScope;
  }): Promise<{ summaries: MetricStreamSummary[] }>;
  getStream(input: { id: string }): Promise<MetricStream>;
  /** Streams the caller can read (`scope` from `resolveCallerReadScope`). */
  listStreamsForPicker(input: { scope: ReadScope }): Promise<StreamForPicker[]>;

  listMetricNames(input: ListMetricNames): Promise<{ names: MetricNameInfo[] }>;
  listLabelKeys(input: ListLabelKeys): Promise<{ keys: string[] }>;
  listLabelValues(input: ListLabelValues): Promise<{ values: string[] }>;
  listMetricSeries(input: ListMetricSeries): Promise<{ series: MetricSeriesInfo[] }>;
  getMetricBuckets(input: GetMetricBuckets): Promise<GetMetricBucketsResult>;
  getMetricBucketsByLabel(
    input: GetMetricBucketsByLabel,
  ): Promise<GetMetricBucketsByLabelResult>;
  listImportantEvents(input: ListImportantEvents): Promise<ListImportantEventsResult>;
  getStreamOverview(input: { streamId: string }): Promise<StreamOverview>;

  // System links (explicit stream -> catalog-system mapping; see ./system-links).
  // The "cannot expose what you cannot see" gate on setSystemLinks runs in the
  // router (injected authorizer), so these stay pure persistence/reads.
  listSystemLinks(input: { streamId: string }): Promise<ListSystemLinksResult>;
  setSystemLinks: SystemLinkOperations["setSystemLinks"];
  listStreamsForSystem(input: {
    systemId: string;
    scope?: ReadScope;
  }): Promise<ListStreamsForSystemResult>;
  listLinkedStreamStatuses(input: {
    systemIds: string[];
    scope?: ReadScope;
  }): Promise<ListLinkedStreamStatusesResult>;
}

export function createMetricstreamService({
  db,
  storage,
  logger,
  rpcClient,
  sourceLifecycle,
  validateEnvironment = acceptAnyEnvironment,
  onLinksChanged,
  beforeLinksChange,
  now = () => new Date(),
}: {
  db: SafeDatabase<typeof schema>;
  storage: Storage;
  logger: Logger;
  /** Platform RPC client for auth grant cleanup on stream delete (optional). */
  rpcClient?: RpcClient;
  /**
   * Telemetry source-lifecycle service. `deleteStream` calls
   * `handleStreamDeleted` best-effort after the stream's own rows and grants are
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
  /** Asked before a stream's links are replaced (see `createSystemLinkOperations`). */
  beforeLinksChange?: ResourceRegistration["beforeLinksChange"];
  /** Injectable clock for deterministic tests. */
  now?: () => Date;
}): MetricstreamService {
  const systemLinkOps: SystemLinkOperations = createSystemLinkOperations({
    db,
    now,
    onLinksChanged,
    beforeLinksChange,
  });

  async function getStreamRowOrThrow(id: string) {
    const [row] = await db
      .select()
      .from(metricStreams)
      .where(eq(metricStreams.id, id))
      .limit(1);
    if (!row) {
      throw notFound({ what: "Metric stream" });
    }
    return row;
  }

  /**
   * The series a `(metricName, labelFilters)` selection matches, each with its
   * value of the `groupBy` label (null without one).
   */
  async function selectMatchingSeries({
    streamId,
    metricName,
    labelFilters,
    groupBy,
  }: {
    streamId: string;
    metricName: string;
    labelFilters?: LabelFilter[];
    groupBy?: string;
  }): Promise<{
    series: Array<{ id: string; value: string | null }>;
    seriesLimit: number | undefined;
  }> {
    const conditions = [
      eq(metricSeries.streamId, streamId),
      eq(metricSeries.name, metricName),
    ];
    if (labelFilters && labelFilters.length > 0) {
      const containment: Record<string, string> = {};
      for (const { key, value } of labelFilters) containment[key] = value;
      conditions.push(
        sql`${metricSeries.labels} @> ${JSON.stringify(containment)}::jsonb`,
      );
    }
    const rows = await db
      .select({
        id: metricSeries.id,
        value:
          groupBy === undefined
            ? sql<string | null>`null`
            : sql<string | null>`${metricSeries.labels} ->> ${groupBy}`,
      })
      .from(metricSeries)
      .where(and(...conditions))
      // Ordered, so a selection over the limit is the same one on every read.
      .orderBy(metricSeries.id)
      .limit(MAX_SELECTED_SERIES + 1);
    return {
      series: rows.slice(0, MAX_SELECTED_SERIES),
      seriesLimit: rows.length > MAX_SELECTED_SERIES ? MAX_SELECTED_SERIES : undefined,
    };
  }

  type Runner = ScopedQueryRunner<typeof schema>;

  /**
   * The grain a window is answered in. The rollup boundary depends on the stream:
   * it is where its minute buckets end.
   */
  async function grainOfWindow({
    streamId,
    from,
    to,
    grain,
  }: {
    streamId: string;
    from: Date;
    to: Date;
    grain?: BucketGrain;
  }): Promise<BucketGrain> {
    const stream = await getStreamRowOrThrow(streamId);
    const { minuteRetentionHours } = MetricStreamConfigSchema.parse(
      stream.config ?? {},
    );
    return resolveGrain({
      from,
      to,
      explicit: grain,
      boundary: rollupBoundary({ now: now(), minuteRetentionHours }),
    });
  }

  /**
   * Run `read` with the tiers a window at `grain` is stored in. Minute grain is
   * the minute tier. Hour grain is both, over the whole window: a bucket is in
   * exactly one of them, and which one depends on when the rollup last ran. They
   * are read in one transaction, and the hour that contains `from` counts whole.
   */
  async function withTiers<T>({
    from,
    to,
    grain,
    read,
  }: {
    from: Date;
    to: Date;
    grain: BucketGrain;
    read: (args: {
      runner: Runner;
      tiers: Array<{ grain: BucketGrain; from: Date; to: Date }>;
    }) => Promise<T>;
  }): Promise<T> {
    if (grain === "minute") {
      return read({ runner: db, tiers: [{ grain: "minute", from, to }] });
    }
    const fromHour = floorToHour(from);
    return withReadSnapshot({
      db,
      run: (tx) =>
        read({
          runner: tx,
          tiers: [
            { grain: "hour", from: fromHour, to },
            { grain: "minute", from: fromHour, to },
          ],
        }),
    });
  }

  /** The points of a set of series over all tiers, in buckets of `grain`. */
  async function readTieredPoints({
    runner,
    tiers,
    seriesIds,
    grain,
  }: {
    runner: Runner;
    tiers: ReadonlyArray<{ grain: BucketGrain; from: Date; to: Date }>;
    seriesIds: string[];
    grain: BucketGrain;
  }): Promise<MetricBucketPoint[]> {
    let points: MetricBucketPoint[] = [];
    for (const tier of tiers) {
      const read = await readBucketPoints({
        runner,
        seriesIds,
        ...tier,
        pointGrain: grain,
      });
      points = mergeMetricPoints(
        points,
        tier.grain === grain ? read : foldMetricPointsByHour(read),
      );
    }
    return points;
  }

  /** The unit registered for a metric name (null when it has none). */
  async function readMetricUnit({
    streamId,
    metricName,
  }: {
    streamId: string;
    metricName: string;
  }): Promise<string | null> {
    const [row] = await db
      .select({ unit: metricNames.unit })
      .from(metricNames)
      .where(
        and(
          eq(metricNames.streamId, streamId),
          eq(metricNames.name, metricName),
        ),
      )
      .limit(1);
    return row?.unit ?? null;
  }

  const singleStream: Omit<MetricstreamService, keyof MetricMultiStreamReads> = {
    ...systemLinkOps,

    async createStream(input, { emitHook }) {
      await validateEnvironment({ environmentId: input.environmentId });
      const config = MetricStreamConfigSchema.parse(input.config ?? {});
      const id = crypto.randomUUID();
      const row = await withScopedTransaction({
        db,
        run: async (tx) => {
          const [inserted] = await tx
            .insert(metricStreams)
            .values({
              id,
              name: input.name,
              description: input.description ?? null,
              environmentId: input.environmentId ?? null,
              config,
            })
            .returning();
          if (!inserted) {
            throw new ORPCError("INTERNAL_SERVER_ERROR", {
              message: "Failed to create metric stream",
            });
          }
          await emitResourceLifecycle({
            emitHook,
            event: "created",
            resourceType: metricstreamResourceTypes.stream,
            ids: [inserted.id],
            tx,
          });
          return inserted;
        },
      });
      return mapStreamRow(row);
    },

    async updateStream({ id, body }, { emitHook }) {
      const existing = await getStreamRowOrThrow(id);
      await validateEnvironment({ environmentId: body.environmentId });
      const nextConfig = body.config
        ? MetricStreamConfigSchema.parse(
            mergePartialUpdate({
              schema: MetricStreamConfigSchema,
              current: existing.config,
              update: body.config,
            }),
          )
        : existing.config;
      const row = await withScopedTransaction({
        db,
        run: async (tx) => {
          const [updated] = await tx
            .update(metricStreams)
            .set({
              name: body.name ?? existing.name,
              description:
                body.description === undefined
                  ? existing.description
                  : body.description,
              environmentId:
                body.environmentId === undefined
                  ? existing.environmentId
                  : body.environmentId,
              config: nextConfig,
              updatedAt: now(),
            })
            .where(eq(metricStreams.id, id))
            .returning();
          if (!updated) {
            throw notFound({ what: "Metric stream" });
          }
          await emitResourceLifecycle({
            emitHook,
            event: "updated",
            resourceType: metricstreamResourceTypes.stream,
            ids: [updated.id],
            changedFields: Object.entries(body)
              .filter(([, value]) => value !== undefined)
              .map(([field]) => field),
            tx,
          });
          return updated;
        },
      });
      return mapStreamRow(row);
    },

    async deleteStream({ id }, { emitHook }) {
      // Explicit cascade (no FKs): every stream-scoped table is cleared by hand
      // in ONE transaction. Buckets key on seriesId, so they are deleted by the
      // stream's series ids (batched). (Push tokens are the platform's now - a
      // `metricstream.push` source instance owns the token; deleting the source
      // there revokes it. Prometheus scrape targets likewise live in the
      // telemetry platform, whose source instances the operator manages there.)
      const deleted = await withScopedTransaction({
        db,
        run: async (tx) => {
          // The stream row first: it waits for writes in flight (they lock the
          // row) and every later write finds no stream.
          const removed = await tx
            .delete(metricStreams)
            .where(eq(metricStreams.id, id))
            .returning({ id: metricStreams.id });

          // Delete buckets for this stream's series in bounded batches, then the
          // series rows themselves.
          for (;;) {
            const batch = await tx
              .select({ id: metricSeries.id })
              .from(metricSeries)
              .where(eq(metricSeries.streamId, id))
              .limit(CASCADE_BATCH);
            if (batch.length === 0) break;
            const ids = batch.map((r) => r.id);
            for (const part of chunk({
              items: ids,
              size: STORAGE_CHUNK_SIZE,
            })) {
              await tx
                .delete(metricMinuteBuckets)
                .where(inArray(metricMinuteBuckets.seriesId, part));
              await tx
                .delete(metricHourlyBuckets)
                .where(inArray(metricHourlyBuckets.seriesId, part));
            }
            await tx.delete(metricSeries).where(inArray(metricSeries.id, ids));
            if (batch.length < CASCADE_BATCH) break;
          }

          await tx.delete(metricNames).where(eq(metricNames.streamId, id));
          await tx
            .delete(metricImportantEvents)
            .where(eq(metricImportantEvents.streamId, id));
          await tx
            .delete(metricStreamSystemLinks)
            .where(eq(metricStreamSystemLinks.streamId, id));
          await tx
            .delete(metricStreamActivity)
            .where(eq(metricStreamActivity.streamId, id));
          // Only a stream that actually existed is announced.
          if (removed.length === 0) return false;
          await emitResourceLifecycle({
            emitHook,
            event: "deleted",
            resourceType: metricstreamResourceTypes.stream,
            ids: [id],
            tx,
          });
          return true;
        },
      });

      // The stream's links went with it: announce so the inheritance edge drops
      // what it derived from them (best-effort, never fails the delete).
      try {
        await onLinksChanged?.();
      } catch (error) {
        logger.warn(`metricstream: link-change announcement failed: ${String(error)}`);
      }

      // Clean up the stream's ReBAC team grants (best-effort).
      await deleteStreamGrants({ rpcClient, streamId: id, logger });

      // Cascade the deletion to the telemetry platform: strip this stream's
      // binding from every source and fully delete sources left binding-less.
      // Best-effort for the same reason as the grant cleanup - the stream's own
      // deletion already succeeded.
      await cascadeSourceDeletion({
        sourceLifecycle,
        signal: "metrics",
        streamId: id,
        logger,
      });

      return { deleted };
    },

    async listStreams({ scope } = {}) {
      const rows = await db
        .select()
        .from(metricStreams)
        .where(
          scope ? readScopeSql({ scope, column: metricStreams.id }) : undefined,
        );
      return { streams: rows.map((row) => mapStreamRow(row)) };
    },

    async listStreamSummaries({ scope } = {}) {
      // ONE set-based batch: base on every stream, then LEFT-fold the activity
      // row and the distinct series count. The caller's read scope is part of the
      // stream query, so only readable streams are summarized.
      const summaries = await withScopedTransaction({
        db,
        run: async (tx) => {
          // SEQUENTIAL on purpose: the three queries share this transaction's ONE
          // pg client, and pg serializes (and deprecates, removing in pg@9)
          // concurrent client.query() calls. Parallelize only across POOL
          // clients (standalone scoped queries), never within a tx.
          const streamRows = await tx
            .select({ id: metricStreams.id, config: metricStreams.config })
            .from(metricStreams)
            .where(
              scope
                ? readScopeSql({ scope, column: metricStreams.id })
                : undefined,
            );
          const activityRows = await tx
            .select({
              streamId: metricStreamActivity.streamId,
              lastReceivedAt: metricStreamActivity.lastReceivedAt,
              approxDatapointsPerMinute:
                metricStreamActivity.approxDatapointsPerMinute,
              droppedSeriesCount: metricStreamActivity.droppedSeriesCount,
            })
            .from(metricStreamActivity);
          const seriesCountRows = await tx
            .select({
              streamId: metricSeries.streamId,
              count: sql<string>`count(*)`,
            })
            .from(metricSeries)
            .groupBy(metricSeries.streamId);
          const activityByStream = new Map(
            activityRows.map((a) => [a.streamId, a]),
          );
          const seriesCountByStream = new Map(
            seriesCountRows.map((r) => [r.streamId, Number(r.count)]),
          );
          return streamRows.map((s): MetricStreamSummary => {
            const activity = activityByStream.get(s.id);
            const config = MetricStreamConfigSchema.parse(s.config ?? {});
            return {
              id: s.id,
              lastReceivedAt: activity?.lastReceivedAt ?? null,
              approxDatapointsPerMinute: Number(
                activity?.approxDatapointsPerMinute ?? 0,
              ),
              seriesCount: seriesCountByStream.get(s.id) ?? 0,
              seriesCap: config.seriesCap,
              droppedSeriesCount: Number(activity?.droppedSeriesCount ?? 0),
            };
          });
        },
      });
      return { summaries };
    },

    async getStream({ id }) {
      return mapStreamRow(await getStreamRowOrThrow(id));
    },

    async listStreamsForPicker({ scope }) {
      const rows = await db
        .select({ id: metricStreams.id, name: metricStreams.name })
        .from(metricStreams)
        .where(readScopeSql({ scope, column: metricStreams.id }))
        .orderBy(metricStreams.name);
      return rows.map((r) => ({ id: r.id, name: r.name }));
    },

    async listMetricNames({ streamId, query, limit }) {
      const names = await listMetricNamesStorage({
        runner: db,
        streamId,
        query,
        limit,
      });
      return { names };
    },

    async listLabelKeys({ streamId, metricName, limit }) {
      const rows = await db
        .selectDistinct({
          key: sql<string>`jsonb_object_keys(${metricSeries.labels})`,
        })
        .from(metricSeries)
        .where(
          and(
            eq(metricSeries.streamId, streamId),
            eq(metricSeries.name, metricName),
          ),
        )
        // ORDER BY the DISTINCT output column by ordinal (Postgres requires the
        // sort key to appear in the SELECT DISTINCT list).
        .orderBy(sql`1`)
        .limit(limit);
      return { keys: rows.map((r) => r.key) };
    },

    async listLabelValues({ streamId, metricName, key, query, limit }) {
      const conditions = [
        eq(metricSeries.streamId, streamId),
        eq(metricSeries.name, metricName),
        sql`(${metricSeries.labels} ->> ${key}) is not null`,
      ];
      if (query) {
        conditions.push(
          sql`(${metricSeries.labels} ->> ${key}) ilike ${containsPattern(query)}`,
        );
      }
      const rows = await db
        .selectDistinct({
          value: sql<string>`${metricSeries.labels} ->> ${key}`,
        })
        .from(metricSeries)
        .where(and(...conditions))
        .orderBy(sql`1`)
        .limit(limit);
      return { values: rows.map((r) => r.value) };
    },

    async listMetricSeries({ streamId, metricName, limit }) {
      const rows = await db
        .select()
        .from(metricSeries)
        .where(
          and(
            eq(metricSeries.streamId, streamId),
            eq(metricSeries.name, metricName),
          ),
        )
        .orderBy(desc(metricSeries.lastSeenAt))
        .limit(limit);
      return {
        series: rows.map((r) => ({
          id: r.id,
          name: r.name,
          labels: r.labels,
          firstSeenAt: r.firstSeenAt,
          lastSeenAt: r.lastSeenAt,
        })),
      };
    },

    async getMetricBuckets(input) {
      const { series, seriesLimit } = await selectMatchingSeries(input);
      const seriesIds = series.map((s) => s.id);
      const grain = await grainOfWindow(input);
      const unit = await readMetricUnit({
        streamId: input.streamId,
        metricName: input.metricName,
      });
      if (seriesIds.length === 0) return { grain, unit, points: [], exemplars: [] };

      // Union the matching series' recent exemplars over the window - the chart's
      // click-through-to-trace markers. Independent of the bucket aggregation, so
      // read it alongside (not inside) the hour-grain transaction.
      const exemplars = await storage.readSeriesExemplars({
        runner: db,
        seriesIds,
        from: input.from,
        to: input.to,
        limit: MAX_CHART_EXEMPLARS,
      });

      const points = await withTiers({
        ...input,
        grain,
        read: ({ runner, tiers }) =>
          readTieredPoints({ runner, tiers, seriesIds, grain }),
      });
      return { grain, unit, points, exemplars, seriesLimit };
    },

    async getMetricBucketsByLabel(input) {
      const { series, seriesLimit } = await selectMatchingSeries(input);
      const seriesIds = series.map((s) => s.id);
      const grain = await grainOfWindow(input);
      const unit = await readMetricUnit(input);
      if (seriesIds.length === 0) return { grain, unit, groups: [], other: null };
      return withTiers({
        ...input,
        grain,
        read: async ({ runner, tiers }) => {
          let totals = new Map<string, SeriesTotals>();
          for (const tier of tiers) {
            totals = mergeSeriesTotals({
              a: totals,
              b: await readSeriesTotals({ runner, seriesIds, ...tier }),
            });
          }
          const split = splitByLabel({
            series,
            totals,
            aggregation: input.aggregation,
            limit: MAX_GROUP_BY_VALUES,
          });
          // At most MAX_GROUP_BY_VALUES reads, one after the other: they share
          // one connection.
          const points = (ids: string[]) =>
            readTieredPoints({ runner, tiers, seriesIds: ids, grain });
          const groups: GetMetricBucketsByLabelResult["groups"] = [];
          for (const group of split.groups) {
            groups.push({ value: group.value, points: await points(group.seriesIds) });
          }
          return {
            grain,
            unit,
            groups,
            other:
              split.other === null
                ? null
                : {
                    valueCount: split.other.valueCount,
                    points: await points(split.other.seriesIds),
                  },
            seriesLimit,
          };
        },
      });
    },

    async listImportantEvents({ streamId, cursor, limit }) {
      const conditions = [eq(metricImportantEvents.streamId, streamId)];
      if (cursor) {
        // Tuple keyset over the (ts DESC, id DESC) order: strictly BEFORE the
        // cursor row. `ts` alone would skip or repeat rows sharing a millisecond
        // (cap/rate events burst at the same ts), so the id breaks the tie.
        conditions.push(
          or(
            lt(metricImportantEvents.ts, cursor.ts),
            and(
              eq(metricImportantEvents.ts, cursor.ts),
              lt(metricImportantEvents.id, cursor.id),
            ),
          )!,
        );
      }
      // Fetch one extra to compute the next cursor without a second query.
      const rows = await db
        .select()
        .from(metricImportantEvents)
        .where(and(...conditions))
        .orderBy(desc(metricImportantEvents.ts), desc(metricImportantEvents.id))
        .limit(limit + 1);
      const events = rows.slice(0, limit).map((row) => mapImportantEventRow(row));
      const last = events.at(-1);
      const nextCursor =
        rows.length > limit && last ? { ts: last.ts, id: last.id } : null;
      return { events, nextCursor };
    },

    async getStreamOverview({ streamId }) {
      const stream = await getStreamRowOrThrow(streamId);
      const config = MetricStreamConfigSchema.parse(stream.config ?? {});
      const [activity, seriesCountRow, topMetrics] = await Promise.all([
        storage.readStreamActivity({ runner: db, streamId }),
        db
          .select({ count: sql<string>`count(*)` })
          .from(metricSeries)
          .where(eq(metricSeries.streamId, streamId)),
        db
          .select()
          .from(metricNames)
          .where(eq(metricNames.streamId, streamId))
          .orderBy(desc(metricNames.seriesCount))
          .limit(OVERVIEW_TOP_METRICS),
      ]);
      return {
        stream: mapStreamRow(stream),
        activity,
        seriesCount: Number(seriesCountRow[0]?.count ?? 0),
        seriesCap: config.seriesCap,
        topMetrics: topMetrics.map((r) => ({
          name: r.name,
          type: r.type,
          counterKind: r.counterKind,
          unit: r.unit,
          help: r.help,
          seriesCount: Number(r.seriesCount),
          lastSeenAt: r.lastSeenAt,
        })),
      };
    },
  };

  return {
    ...singleStream,
    // Multi-stream reads for the Signals explorer (see ./multi-stream). The
    // router authorizes the stream scope before calling them.
    ...createMetricMultiStreamReads({ db }),
  };
}

// =============================================================================
// HELPERS
// =============================================================================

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
      "metricstream: rpcClient not provided; skipped team-grant cleanup for deleted stream (grants may orphan).",
    );
    return;
  }
  try {
    await rpcClient.forPlugin(AuthApi).deleteObjectRelations({
      objectType: metricstreamResourceTypes.stream,
      objectId: streamId,
    });
  } catch (error) {
    logger.warn(
      `metricstream: failed to delete team grants for stream ${streamId}: ${String(error)}`,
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
  signal: "metrics";
  streamId: string;
  logger: Logger;
}): Promise<void> {
  if (!sourceLifecycle) {
    logger.warn(
      "metricstream: telemetry source lifecycle not provided; skipped source cascade for deleted stream (bindings may orphan).",
    );
    return;
  }
  try {
    await sourceLifecycle.handleStreamDeleted({ signal, streamId });
  } catch (error) {
    logger.warn(
      `metricstream: failed to cascade telemetry source deletion for stream ${streamId}: ${String(error)}`,
    );
  }
}

// =============================================================================
// ROW MAPPERS
// =============================================================================

function mapStreamRow(row: typeof metricStreams.$inferSelect): MetricStream {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    environmentId: row.environmentId,
    config: MetricStreamConfigSchema.parse(row.config ?? {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapImportantEventRow(
  row: typeof metricImportantEvents.$inferSelect,
): ImportantEvent {
  return {
    id: row.id,
    streamId: row.streamId,
    ts: row.ts,
    type: row.type,
    title: row.title,
    detail: row.detail,
    createdAt: row.createdAt,
  };
}
