import { readScopeSql, type ScopedQueryRunner } from "@checkstack/backend-api";
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type {
  SearchTraces,
  SearchTracesResult,
  TraceSummary,
} from "@checkstack/tracestream-common";
import * as schema from "../../schema";
import { traceSummaries } from "../../schema";
import type {
  StoredTrace,
  StreamSummaryCounts,
  SummaryFlushInput,
  TraceSummaryStore,
} from "../ports";
import type { DecisionCandidate } from "../decision";
import { MAX_SEARCH_TERMS, searchTerm, searchTermsOf } from "../search-terms";
import { chunk, floorToHour, STORAGE_CHUNK_SIZE, RETENTION_DELETE_BATCH } from "../time";

type Runner = ScopedQueryRunner<typeof schema>;

/** What a summary is read as: the search terms are only ever compared. */
const summaryColumns = {
  streamId: traceSummaries.streamId,
  traceId: traceSummaries.traceId,
  rootServiceName: traceSummaries.rootServiceName,
  rootSpanName: traceSummaries.rootSpanName,
  startTs: traceSummaries.startTs,
  durationMs: traceSummaries.durationMs,
  spanCount: traceSummaries.spanCount,
  errorSpanCount: traceSummaries.errorSpanCount,
  hasError: traceSummaries.hasError,
  retained: traceSummaries.retained,
  lastSpanAt: traceSummaries.lastSpanAt,
};

type SummaryRow = Pick<
  typeof traceSummaries.$inferSelect,
  keyof typeof summaryColumns
>;

function mapRow(row: SummaryRow): TraceSummary {
  return {
    traceId: row.traceId,
    rootServiceName: row.rootServiceName,
    rootSpanName: row.rootSpanName,
    startTs: row.startTs,
    durationMs: row.durationMs,
    spanCount: row.spanCount,
    errorSpanCount: row.errorSpanCount,
    hasError: row.hasError,
    retained: row.retained,
    lastSpanAt: row.lastSpanAt,
  };
}

/**
 * Pre-aggregate a flush batch by `(streamId, traceId)` in JS: Postgres rejects
 * an ON CONFLICT whose single statement proposes two rows with the same conflict
 * target, so identical traces in one flush MUST be folded here first (with the
 * SAME rules the SQL upsert applies against an existing row).
 */
function foldBatch(summaries: SummaryFlushInput[]): SummaryFlushInput[] {
  const byKey = new Map<string, SummaryFlushInput>();
  for (const s of summaries) {
    const key = `${s.streamId} ${s.traceId}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...s });
      continue;
    }
    // Date comparison, NOT Math.min/max (those coerce Dates to numbers).
    if (s.startTs < existing.startTs) existing.startTs = s.startTs;
    if (s.lastSpanAt > existing.lastSpanAt) existing.lastSpanAt = s.lastSpanAt;
    if (s.receivedAt > existing.receivedAt) existing.receivedAt = s.receivedAt;
    existing.spanCount += s.spanCount;
    existing.errorSpanCount += s.errorSpanCount;
    existing.hasError = existing.hasError || s.hasError;
    existing.rootServiceName = existing.rootServiceName ?? s.rootServiceName;
    existing.rootSpanName = existing.rootSpanName ?? s.rootSpanName;
    existing.operations = [...existing.operations, ...s.operations];
  }
  // In key order, so two pods writing the same traces cannot deadlock.
  return [...byKey.values()].toSorted((a, b) => (a.traceId < b.traceId ? -1 : 1));
}

/**
 * The trace has a span of this service and operation (one span with both). Rows
 * from before the search terms only know their first span. Each side of the `or`
 * has an index of its own, so a rare name is found without reading the range.
 */
function containsSpan({
  streamIds,
  serviceName,
  spanName,
}: {
  streamIds: string[];
  serviceName?: string;
  spanName?: string;
}): SQL | undefined {
  if (serviceName === undefined && spanName === undefined) return undefined;
  return or(
    arrayOverlaps(
      traceSummaries.searchTerms,
      streamIds.map((streamId) => searchTerm({ streamId, serviceName, spanName })),
    ),
    and(
      isNull(traceSummaries.searchTerms),
      serviceName === undefined
        ? undefined
        : eq(traceSummaries.rootServiceName, serviceName),
      spanName === undefined
        ? undefined
        : eq(traceSummaries.rootSpanName, spanName),
    ),
  );
}

/** Nothing arrived for the trace after `at`. */
function receivedBefore(at: Date): SQL | undefined {
  return or(
    isNull(traceSummaries.lastReceivedAt),
    lte(traceSummaries.lastReceivedAt, at),
  );
}

export function createTraceSummaryStore({ runner }: { runner: Runner }): TraceSummaryStore {
  return {
    async upsertFromFlush({ summaries }) {
      if (summaries.length === 0) return;
      const folded = foldBatch(summaries);
      // duration = union extent = max(end) - min(start), in ms.
      const duration = sql`extract(epoch from (greatest(${traceSummaries.lastSpanAt}, excluded.last_span_at) - least(${traceSummaries.startTs}, excluded.start_ts))) * 1000`;
      // Sampled out before it was complete: these late spans may be the reason to
      // keep it, so the next decision pass looks again.
      const reopened = sql`${traceSummaries.retained} = false and (excluded.has_error or ${duration} > ${traceSummaries.durationMs})`;
      // Names not on the row yet go behind those it has, up to the limit. A row
      // from before the terms stays without: some of its names would read as all.
      const newTerms = sql`array(select t from unnest(excluded.search_terms) as t where t <> all(${traceSummaries.searchTerms}))`;
      const searchTerms = sql`case when ${traceSummaries.searchTerms} is null or excluded.search_terms is null or ${traceSummaries.searchTerms} @> excluded.search_terms then ${traceSummaries.searchTerms} else (${traceSummaries.searchTerms} || ${newTerms})[1:${sql.raw(String(MAX_SEARCH_TERMS))}] end`;
      for (const part of chunk({ items: folded, size: STORAGE_CHUNK_SIZE })) {
        await runner
          .insert(traceSummaries)
          .values(
            part.map((s) => ({
              streamId: s.streamId,
              traceId: s.traceId,
              rootServiceName: s.rootServiceName,
              rootSpanName: s.rootSpanName,
              startTs: s.startTs,
              // First-insert duration; the upsert recomputes from timestamps.
              durationMs: Math.max(
                0,
                s.lastSpanAt.getTime() - s.startTs.getTime(),
              ),
              spanCount: s.spanCount,
              errorSpanCount: s.errorSpanCount,
              hasError: s.hasError,
              retained: null,
              decidedAt: null,
              lastSpanAt: s.lastSpanAt,
              lastReceivedAt: s.receivedAt,
              searchTerms: searchTermsOf(s),
            })),
          )
          .onConflictDoUpdate({
            target: [traceSummaries.streamId, traceSummaries.traceId],
            set: {
              startTs: sql`least(${traceSummaries.startTs}, excluded.start_ts)`,
              lastSpanAt: sql`greatest(${traceSummaries.lastSpanAt}, excluded.last_span_at)`,
              lastReceivedAt: sql`greatest(${traceSummaries.lastReceivedAt}, excluded.last_received_at)`,
              durationMs: duration,
              retained: sql`case when ${reopened} then null else ${traceSummaries.retained} end`,
              decidedAt: sql`case when ${reopened} then null else ${traceSummaries.decidedAt} end`,
              spanCount: sql`${traceSummaries.spanCount} + excluded.span_count`,
              errorSpanCount: sql`${traceSummaries.errorSpanCount} + excluded.error_span_count`,
              hasError: sql`${traceSummaries.hasError} or excluded.has_error`,
              rootServiceName: sql`coalesce(${traceSummaries.rootServiceName}, excluded.root_service_name)`,
              rootSpanName: sql`coalesce(${traceSummaries.rootSpanName}, excluded.root_span_name)`,
              searchTerms,
              // A late span re-opens an already-swept trace so the next hot
              // sweep deletes that span too.
              spansSweptAt: null,
            },
          });
      }
    },

    async storedTraces({ streamId, traceIds }) {
      const out = new Map<string, StoredTrace>();
      for (const part of chunk({ items: traceIds, size: STORAGE_CHUNK_SIZE })) {
        const rows = await runner
          .select({
            traceId: traceSummaries.traceId,
            spanCount: traceSummaries.spanCount,
            rootSpanName: traceSummaries.rootSpanName,
            hasError: traceSummaries.hasError,
          })
          .from(traceSummaries)
          .where(
            and(
              eq(traceSummaries.streamId, streamId),
              inArray(traceSummaries.traceId, part),
            ),
          );
        for (const { traceId, spanCount, rootSpanName, hasError } of rows) {
          out.set(traceId, { spanCount, hasRoot: rootSpanName !== null, hasError });
        }
      }
      return out;
    },

    async listUndecidedReadyForDecision({ streamId, olderThan, limit }) {
      const rows = await runner
        .select({
          traceId: traceSummaries.traceId,
          hasError: traceSummaries.hasError,
          durationMs: traceSummaries.durationMs,
          startTs: traceSummaries.startTs,
        })
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            isNull(traceSummaries.retained),
            lte(traceSummaries.lastSpanAt, olderThan),
            receivedBefore(olderThan),
          ),
        )
        .orderBy(asc(traceSummaries.lastSpanAt))
        .limit(limit);
      return rows satisfies DecisionCandidate[];
    },

    async markDecided({ streamId, traceIds, retained, decidedAt, settledBefore }) {
      if (traceIds.length === 0) return;
      for (const part of chunk({ items: traceIds, size: STORAGE_CHUNK_SIZE })) {
        await runner
          .update(traceSummaries)
          .set({ retained, decidedAt })
          .where(
            and(
              eq(traceSummaries.streamId, streamId),
              inArray(traceSummaries.traceId, part),
              receivedBefore(settledBefore),
            ),
          );
      }
    },

    async countRetainedByHour({ streamId, hourStarts }) {
      const out = new Map<number, number>();
      if (hourStarts.length === 0) return out;
      const wanted = new Set(hourStarts.map((h) => floorToHour(h).getTime()));
      const epochs = [...wanted];
      const from = new Date(Math.min(...epochs));
      const to = new Date(Math.max(...epochs) + 3_600_000);
      // Floor to the hour in UTC via epoch math, NOT `date_trunc('hour', ...)`:
      // date_trunc truncates in the session time zone, whose boundaries do not
      // match `floorToHour`'s UTC keys (and half-hour-offset zones never align).
      // `extract(epoch ...)` is TZ-independent (seconds since the UTC epoch).
      const hourEpochSeconds = sql<string>`floor(extract(epoch from ${traceSummaries.startTs}) / 3600) * 3600`;
      const rows = await runner
        .select({
          hourEpochSeconds,
          count: sql<string>`count(*)`,
        })
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            eq(traceSummaries.retained, true),
            gte(traceSummaries.startTs, from),
            lt(traceSummaries.startTs, to),
          ),
        )
        .groupBy(hourEpochSeconds);
      for (const row of rows) {
        const epoch = Number(row.hourEpochSeconds) * 1000;
        if (wanted.has(epoch)) out.set(epoch, Number(row.count));
      }
      return out;
    },

    async searchSummaries(input: SearchTraces): Promise<SearchTracesResult> {
      const conditions = [
        eq(traceSummaries.streamId, input.streamId),
        gte(traceSummaries.startTs, input.from),
        lt(traceSummaries.startTs, input.to),
      ];
      const contained = containsSpan({
        streamIds: [input.streamId],
        serviceName: input.serviceName,
        spanName: input.spanName,
      });
      if (contained) conditions.push(contained);
      if (input.status === "error") {
        conditions.push(eq(traceSummaries.hasError, true));
      } else if (input.status === "ok") {
        conditions.push(eq(traceSummaries.hasError, false));
      }
      if (input.minDurationMs !== undefined) {
        conditions.push(gte(traceSummaries.durationMs, input.minDurationMs));
      }
      if (input.maxDurationMs !== undefined) {
        conditions.push(lte(traceSummaries.durationMs, input.maxDurationMs));
      }
      if (input.traceId) {
        conditions.push(eq(traceSummaries.traceId, input.traceId));
      }
      if (input.cursor) {
        // Keyset on (startTs desc, traceId desc): page strictly after the cursor.
        conditions.push(
          or(
            lt(traceSummaries.startTs, input.cursor.startTs),
            and(
              eq(traceSummaries.startTs, input.cursor.startTs),
              lt(traceSummaries.traceId, input.cursor.traceId),
            ),
          )!,
        );
      }
      const rows = await runner
        .select(summaryColumns)
        .from(traceSummaries)
        .where(and(...conditions))
        .orderBy(desc(traceSummaries.startTs), desc(traceSummaries.traceId))
        .limit(input.limit + 1);
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      const nextCursor =
        rows.length > input.limit && last
          ? { startTs: last.startTs, traceId: last.traceId }
          : null;
      return { traces: page.map((row) => mapRow(row)), nextCursor };
    },

    async searchSummariesInStreams(input) {
      if (input.streamIds.length === 0) return { traces: [], nextCursor: null };
      // `stream_id = ANY(...)` + `start_ts` bounds ride
      // `trace_summaries_stream_start_idx` (stream_id, start_ts desc).
      const conditions = [
        inArray(traceSummaries.streamId, input.streamIds),
        gte(traceSummaries.startTs, input.from),
        lt(traceSummaries.startTs, input.to),
      ];
      const contained = containsSpan({
        streamIds: input.streamIds,
        serviceName: input.serviceName,
        spanName: input.spanName,
      });
      if (contained) conditions.push(contained);
      if (input.status === "error") {
        conditions.push(eq(traceSummaries.hasError, true));
      } else if (input.status === "ok") {
        conditions.push(eq(traceSummaries.hasError, false));
      }
      if (input.minDurationMs !== undefined) {
        conditions.push(gte(traceSummaries.durationMs, input.minDurationMs));
      }
      if (input.traceId) {
        conditions.push(eq(traceSummaries.traceId, input.traceId));
      }
      if (input.cursor) {
        // Keyset on (startTs, traceId, streamId) desc: a trace id may appear
        // in two streams, so the stream id completes the total order.
        const { startTs, traceId, streamId } = input.cursor;
        conditions.push(
          or(
            lt(traceSummaries.startTs, startTs),
            and(
              eq(traceSummaries.startTs, startTs),
              or(
                lt(traceSummaries.traceId, traceId),
                and(
                  eq(traceSummaries.traceId, traceId),
                  lt(traceSummaries.streamId, streamId),
                ),
              ),
            ),
          )!,
        );
      }
      const rows = await runner
        .select(summaryColumns)
        .from(traceSummaries)
        .where(and(...conditions))
        .orderBy(
          desc(traceSummaries.startTs),
          desc(traceSummaries.traceId),
          desc(traceSummaries.streamId),
        )
        .limit(input.limit + 1);
      const page = rows.slice(0, input.limit);
      const last = page.at(-1);
      return {
        traces: page.map((row) => ({ ...mapRow(row), streamId: row.streamId })),
        nextCursor:
          rows.length > input.limit && last
            ? {
                startTs: last.startTs,
                traceId: last.traceId,
                streamId: last.streamId,
              }
            : null,
      };
    },

    async countSummariesInStreams({ streamIds, from, to }) {
      if (streamIds.length === 0) return [];
      const rows = await runner
        .select({
          streamId: traceSummaries.streamId,
          total: sql<string>`count(*)`,
          errors: sql<string>`count(*) filter (where ${traceSummaries.hasError})`,
        })
        .from(traceSummaries)
        .where(
          and(
            inArray(traceSummaries.streamId, streamIds),
            gte(traceSummaries.startTs, from),
            lt(traceSummaries.startTs, to),
          ),
        )
        .groupBy(traceSummaries.streamId);
      return rows
        .map((row) => ({
          streamId: row.streamId,
          total: Number(row.total),
          errors: Number(row.errors),
        }))
        .toSorted((a, b) => a.streamId.localeCompare(b.streamId));
    },

    async getSummary({ streamId, traceId }) {
      const [row] = await runner
        .select(summaryColumns)
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            eq(traceSummaries.traceId, traceId),
          ),
        )
        .limit(1);
      return row ? mapRow(row) : null;
    },

    async findByTraceId({ traceId, scope }) {
      const rows = await runner
        .select(summaryColumns)
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.traceId, traceId),
            scope
              ? readScopeSql({ scope, column: traceSummaries.streamId })
              : undefined,
          ),
        );
      return rows.map((row) => ({ streamId: row.streamId, summary: mapRow(row) }));
    },

    async listUnsweptUnretainedTracesBefore({ streamId, cutoff, limit }) {
      // Predicates match `trace_summaries_sweep_idx`'s partial-index condition.
      const rows = await runner
        .select({ traceId: traceSummaries.traceId })
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            eq(traceSummaries.retained, false),
            isNull(traceSummaries.spansSweptAt),
            lt(traceSummaries.lastSpanAt, cutoff),
          ),
        )
        .orderBy(asc(traceSummaries.lastSpanAt))
        .limit(limit);
      return rows.map((r) => r.traceId);
    },

    async markSpansSwept({ streamId, traceIds, sweptAt }) {
      if (traceIds.length === 0) return;
      for (const part of chunk({ items: traceIds, size: STORAGE_CHUNK_SIZE })) {
        await runner
          .update(traceSummaries)
          .set({ spansSweptAt: sweptAt })
          .where(
            and(
              eq(traceSummaries.streamId, streamId),
              inArray(traceSummaries.traceId, part),
            ),
          );
      }
    },

    async overviewTotals({ streamId, since }) {
      const [row] = await runner
        .select({
          spans: sql<string>`coalesce(sum(${traceSummaries.spanCount}), 0)`,
          traces: sql<string>`count(*)`,
          errorTraces: sql<string>`count(*) filter (where ${traceSummaries.hasError})`,
          retainedTraces: sql<string>`count(*) filter (where ${traceSummaries.retained})`,
        })
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            gte(traceSummaries.startTs, since),
          ),
        );
      return {
        spans: Number(row?.spans ?? 0),
        traces: Number(row?.traces ?? 0),
        errorTraces: Number(row?.errorTraces ?? 0),
        retainedTraces: Number(row?.retainedTraces ?? 0),
      };
    },

    async slowestRetained({ streamId, since, limit }) {
      const rows = await runner
        .select(summaryColumns)
        .from(traceSummaries)
        .where(
          and(
            eq(traceSummaries.streamId, streamId),
            eq(traceSummaries.retained, true),
            gte(traceSummaries.startTs, since),
          ),
        )
        .orderBy(desc(traceSummaries.durationMs))
        .limit(limit);
      return rows.map((row) => mapRow(row));
    },

    async countsForStreams({ streamIds, since }) {
      if (streamIds.length === 0) return [] satisfies StreamSummaryCounts[];
      const rows = await runner
        .select({
          streamId: traceSummaries.streamId,
          traces24h: sql<string>`count(*)`,
          errorTraces24h: sql<string>`count(*) filter (where ${traceSummaries.hasError})`,
        })
        .from(traceSummaries)
        .where(
          and(
            inArray(traceSummaries.streamId, streamIds),
            gte(traceSummaries.startTs, since),
          ),
        )
        .groupBy(traceSummaries.streamId);
      return rows.map((r) => ({
        streamId: r.streamId,
        traces24h: Number(r.traces24h),
        errorTraces24h: Number(r.errorTraces24h),
      }));
    },

    async deleteSummariesBefore({
      streamId,
      cutoff,
      limit = RETENTION_DELETE_BATCH,
    }) {
      let deleted = 0;
      for (;;) {
        const rows = await runner
          .select({ traceId: traceSummaries.traceId })
          .from(traceSummaries)
          .where(
            and(
              eq(traceSummaries.streamId, streamId),
              lt(traceSummaries.startTs, cutoff),
            ),
          )
          .limit(limit);
        if (rows.length === 0) break;
        await runner
          .delete(traceSummaries)
          .where(
            and(
              eq(traceSummaries.streamId, streamId),
              inArray(
                traceSummaries.traceId,
                rows.map((r) => r.traceId),
              ),
            ),
          );
        deleted += rows.length;
        if (rows.length < limit) break;
      }
      return deleted;
    },

    async deleteAllForStream({ streamId }) {
      await runner
        .delete(traceSummaries)
        .where(eq(traceSummaries.streamId, streamId));
    },
  };
}
