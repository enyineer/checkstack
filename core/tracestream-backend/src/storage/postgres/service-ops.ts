import type { ScopedQueryRunner } from "@checkstack/backend-api";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import type {
  TraceOperationInfo,
  TraceServiceInfo,
} from "@checkstack/tracestream-common";
import * as schema from "../../schema";
import { traceServiceOps } from "../../schema";
import type {
  CatalogDrops,
  CatalogTouchInput,
  ServiceOpCatalogStore,
} from "../ports";
import { chunk, STORAGE_CHUNK_SIZE, RETENTION_DELETE_BATCH } from "../time";

type Runner = ScopedQueryRunner<typeof schema>;

/** Collapse sightings to one row per `(service, op)`, keeping the latest seen. */
function dedupe(entries: CatalogTouchInput[]): CatalogTouchInput[] {
  const byKey = new Map<string, CatalogTouchInput>();
  for (const e of entries) {
    const key = `${e.serviceName}\u0000${e.spanName}`;
    const existing = byKey.get(key);
    if (!existing || e.seenAt > existing.seenAt) byKey.set(key, { ...e });
  }
  // In key order, so two pods writing the same operations cannot deadlock.
  return [...byKey]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, entry]) => entry);
}

export function createServiceOpCatalogStore({
  runner,
}: {
  runner: Runner;
}): ServiceOpCatalogStore {
  return {
    async touch({ streamId, entries, serviceCap, operationCapPerService }) {
      const droppedServices = new Set<string>();
      const droppedOperations = new Map<string, Set<string>>();
      const drops: CatalogDrops = { droppedServices, droppedOperations };
      const deduped = dedupe(entries);
      if (deduped.length === 0) return drops;

      // Existing distinct services in the stream (bounded by serviceCap).
      const serviceRows = await runner
        .selectDistinct({ serviceName: traceServiceOps.serviceName })
        .from(traceServiceOps)
        .where(eq(traceServiceOps.streamId, streamId));
      const existingServices = new Set(serviceRows.map((r) => r.serviceName));

      // Existing ops for the services this batch touches (to size the op caps
      // and tell "touch existing" from "introduce new op").
      const touchedServices = [...new Set(deduped.map((e) => e.serviceName))];
      const existingOps = new Map<string, Set<string>>();
      for (const part of chunk({ items: touchedServices, size: STORAGE_CHUNK_SIZE })) {
        const rows = await runner
          .select({
            serviceName: traceServiceOps.serviceName,
            spanName: traceServiceOps.spanName,
          })
          .from(traceServiceOps)
          .where(
            and(
              eq(traceServiceOps.streamId, streamId),
              inArray(traceServiceOps.serviceName, part),
            ),
          );
        for (const r of rows) {
          let set = existingOps.get(r.serviceName);
          if (!set) existingOps.set(r.serviceName, (set = new Set()));
          set.add(r.spanName);
        }
      }

      const admitted: CatalogTouchInput[] = [];
      const newServices = new Set<string>();
      const newOps = new Map<string, Set<string>>();

      for (const e of deduped) {
        const serviceKnown =
          existingServices.has(e.serviceName) || newServices.has(e.serviceName);
        const opKnown = existingOps.get(e.serviceName)?.has(e.spanName) ?? false;
        if (opKnown) {
          admitted.push(e);
          continue;
        }
        if (!serviceKnown) {
          if (existingServices.size + newServices.size >= serviceCap) {
            droppedServices.add(e.serviceName);
            continue;
          }
          newServices.add(e.serviceName);
          newOps.set(e.serviceName, new Set([e.spanName]));
          admitted.push(e);
          continue;
        }
        // Known service, new op: enforce the per-service operation cap.
        const currentOps =
          (existingOps.get(e.serviceName)?.size ?? 0) +
          (newOps.get(e.serviceName)?.size ?? 0);
        if (currentOps >= operationCapPerService) {
          const dropped = droppedOperations.get(e.serviceName) ?? new Set();
          droppedOperations.set(e.serviceName, dropped.add(e.spanName));
          continue;
        }
        let set = newOps.get(e.serviceName);
        if (!set) newOps.set(e.serviceName, (set = new Set()));
        set.add(e.spanName);
        admitted.push(e);
      }

      for (const part of chunk({ items: admitted, size: STORAGE_CHUNK_SIZE })) {
        await runner
          .insert(traceServiceOps)
          .values(
            part.map((e) => ({
              streamId,
              serviceName: e.serviceName,
              spanName: e.spanName,
              kind: e.kind,
              firstSeenAt: e.seenAt,
              lastSeenAt: e.seenAt,
            })),
          )
          .onConflictDoUpdate({
            target: [
              traceServiceOps.streamId,
              traceServiceOps.serviceName,
              traceServiceOps.spanName,
            ],
            set: {
              lastSeenAt: sql`greatest(${traceServiceOps.lastSeenAt}, excluded.last_seen_at)`,
              kind: sql`excluded.kind`,
            },
          });
      }

      return drops;
    },

    async listServices({ streamId }) {
      const rows = await runner
        .select({
          serviceName: traceServiceOps.serviceName,
          operationCount: sql<string>`count(*)`,
          // Raw sql aggregates bypass Drizzle's column mapping, so pg would hand back
          // a string; `mapWith` decodes it like the column itself (a Date).
          lastSeenAt: sql<Date>`max(${traceServiceOps.lastSeenAt})`.mapWith(
            traceServiceOps.lastSeenAt,
          ),
        })
        .from(traceServiceOps)
        .where(eq(traceServiceOps.streamId, streamId))
        .groupBy(traceServiceOps.serviceName)
        .orderBy(asc(traceServiceOps.serviceName));
      return rows.map(
        (r): TraceServiceInfo => ({
          serviceName: r.serviceName,
          operationCount: Number(r.operationCount),
          lastSeenAt: r.lastSeenAt,
        }),
      );
    },

    async listOperations({ streamId, serviceName }) {
      const rows = await runner
        .select({
          spanName: traceServiceOps.spanName,
          kind: traceServiceOps.kind,
          lastSeenAt: traceServiceOps.lastSeenAt,
        })
        .from(traceServiceOps)
        .where(
          and(
            eq(traceServiceOps.streamId, streamId),
            eq(traceServiceOps.serviceName, serviceName),
          ),
        )
        .orderBy(asc(traceServiceOps.spanName));
      return rows.map(
        (r): TraceOperationInfo => ({
          spanName: r.spanName,
          kind: r.kind,
          lastSeenAt: r.lastSeenAt,
        }),
      );
    },

    async serviceCountsForStreams({ streamIds }) {
      const out = new Map<string, number>();
      if (streamIds.length === 0) return out;
      const rows = await runner
        .select({
          streamId: traceServiceOps.streamId,
          count: sql<string>`count(distinct ${traceServiceOps.serviceName})`,
        })
        .from(traceServiceOps)
        .where(inArray(traceServiceOps.streamId, streamIds))
        .groupBy(traceServiceOps.streamId);
      for (const r of rows) out.set(r.streamId, Number(r.count));
      return out;
    },

    async deleteStale({ streamId, cutoff, limit = RETENTION_DELETE_BATCH }) {
      let deleted = 0;
      for (;;) {
        const doomed = await runner
          .select({
            serviceName: traceServiceOps.serviceName,
            spanName: traceServiceOps.spanName,
          })
          .from(traceServiceOps)
          .where(
            and(
              eq(traceServiceOps.streamId, streamId),
              lt(traceServiceOps.lastSeenAt, cutoff),
            ),
          )
          .limit(limit);
        if (doomed.length === 0) break;
        for (const part of chunk({ items: doomed, size: STORAGE_CHUNK_SIZE })) {
          await runner.delete(traceServiceOps).where(
            sql`(${traceServiceOps.streamId}, ${traceServiceOps.serviceName}, ${traceServiceOps.spanName}) in (${sql.join(
              part.map((p) => sql`(${streamId}, ${p.serviceName}, ${p.spanName})`),
              sql`, `,
            )})`,
          );
        }
        deleted += doomed.length;
        if (doomed.length < limit) break;
      }
      return deleted;
    },

    async deleteAllForStream({ streamId }) {
      await runner
        .delete(traceServiceOps)
        .where(eq(traceServiceOps.streamId, streamId));
    },
  };
}
