import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import type { TraceSpan } from "@checkstack/tracestream-common";
import * as schema from "../../schema";
import { traceSpans } from "../../schema";
import type { InsertSpanInput, InsertedSpanKey, SpanStore } from "../ports";
import { chunk, STORAGE_CHUNK_SIZE, RETENTION_DELETE_BATCH } from "../time";

type Runner = ScopedQueryRunner<typeof schema>;

type SpanRow = typeof traceSpans.$inferSelect;

function mapRow(row: SpanRow): TraceSpan {
  return {
    id: String(row.id),
    traceId: row.traceId,
    spanId: row.spanId,
    parentSpanId: row.parentSpanId,
    name: row.name,
    kind: row.kind,
    serviceName: row.serviceName,
    startTs: row.startTs,
    // endTs is derived from the precomputed duration (schema stores start + dur).
    endTs: new Date(row.startTs.getTime() + row.durationMs),
    durationMs: row.durationMs,
    statusCode: row.statusCode,
    statusMessage: row.statusMessage,
    attributes: row.attributes,
    events: row.events,
    links: row.links,
    resourceAttributes: row.resourceAttributes,
  };
}

export function createSpanStore({ runner }: { runner: Runner }): SpanStore {
  return {
    async insertSpans({ spans }) {
      if (spans.length === 0) return [];

      // Collapse duplicates WITHIN the batch first (keep-first): the DB unique
      // index rejects cross-batch dupes, but two identical (traceId, spanId)
      // rows in the SAME insert would violate it and abort the statement.
      const deduped: InsertSpanInput[] = [];
      const seen = new Set<string>();
      for (const s of spans) {
        const key = `${s.traceId}\u0000${s.spanId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        deduped.push(s);
      }

      const inserted: InsertedSpanKey[] = [];
      for (const part of chunk({ items: deduped, size: STORAGE_CHUNK_SIZE })) {
        const rows = await runner
          .insert(traceSpans)
          .values(
            part.map((s) => ({
              streamId: s.streamId,
              traceId: s.traceId,
              spanId: s.spanId,
              parentSpanId: s.parentSpanId,
              name: s.name,
              kind: s.kind,
              serviceName: s.serviceName,
              startTs: s.startTs,
              durationMs: s.durationMs,
              statusCode: s.statusCode,
              statusMessage: s.statusMessage,
              attributes: s.attributes,
              events: s.events,
              links: s.links,
              resourceAttributes: s.resourceAttributes,
            })),
          )
          // At-least-once delivery re-sends spans; skip rows already stored so a
          // retry is a no-op instead of a unique-violation.
          .onConflictDoNothing({
            target: [traceSpans.streamId, traceSpans.traceId, traceSpans.spanId],
          })
          .returning({
            traceId: traceSpans.traceId,
            spanId: traceSpans.spanId,
          });
        inserted.push(...rows);
      }
      return inserted;
    },

    async listStoredKeys({ streamId, keys }) {
      const found: InsertedSpanKey[] = [];
      for (const part of chunk({ items: keys, size: STORAGE_CHUNK_SIZE })) {
        const wanted = new Set(part.map((k) => `${k.traceId} ${k.spanId}`));
        const rows = await runner
          .select({ traceId: traceSpans.traceId, spanId: traceSpans.spanId })
          .from(traceSpans)
          .where(
            and(
              eq(traceSpans.streamId, streamId),
              inArray(traceSpans.traceId, [...new Set(part.map((k) => k.traceId))]),
              inArray(traceSpans.spanId, part.map((k) => k.spanId)),
            ),
          );
        found.push(...rows.filter((k) => wanted.has(`${k.traceId} ${k.spanId}`)));
      }
      return found;
    },

    async listSpansForTrace({ streamId, traceId, limit }) {
      const rows = await runner
        .select()
        .from(traceSpans)
        .where(
          and(eq(traceSpans.streamId, streamId), eq(traceSpans.traceId, traceId)),
        )
        .orderBy(
          // `false` sorts first: the first step, then failures, then the oldest.
          sql`${traceSpans.parentSpanId} is not null`,
          sql`${traceSpans.statusCode} <> 'error'`,
          asc(traceSpans.startTs),
          asc(traceSpans.id),
        )
        .limit(limit);
      return rows
        .toSorted((a, b) => a.startTs.getTime() - b.startTs.getTime() || a.id - b.id)
        .map((row) => mapRow(row));
    },

    async deleteSpansOfTraces({ streamId, traceIds }) {
      if (traceIds.length === 0) return 0;
      let deleted = 0;
      for (const part of chunk({ items: traceIds, size: STORAGE_CHUNK_SIZE })) {
        const rows = await runner
          .delete(traceSpans)
          .where(
            and(
              eq(traceSpans.streamId, streamId),
              inArray(traceSpans.traceId, part),
            ),
          )
          .returning({ id: traceSpans.id });
        deleted += rows.length;
      }
      return deleted;
    },

    async deleteSpansBefore({ streamId, cutoff, limit = RETENTION_DELETE_BATCH }) {
      let deleted = 0;
      for (;;) {
        const rows = await runner
          .select({ id: traceSpans.id })
          .from(traceSpans)
          .where(
            and(eq(traceSpans.streamId, streamId), lt(traceSpans.startTs, cutoff)),
          )
          .limit(limit);
        if (rows.length === 0) break;
        await runner.delete(traceSpans).where(
          inArray(
            traceSpans.id,
            rows.map((r) => r.id),
          ),
        );
        deleted += rows.length;
        if (rows.length < limit) break;
      }
      return deleted;
    },

    async deleteAllForStream({ streamId }) {
      await runner.delete(traceSpans).where(eq(traceSpans.streamId, streamId));
    },
  };
}
