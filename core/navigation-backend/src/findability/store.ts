import { gte, lt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "../schema";
import type { FindabilityRow } from "./logic";

/**
 * Persistence for findability telemetry: daily aggregate counters in the
 * plugin's own Postgres table, shared by every pod. Nothing here is keyed by
 * a user.
 */
export interface FindabilityStore {
  /** Add `rows` to the counters of `day` (atomic upsert-increment). */
  increment(props: { day: string; rows: FindabilityRow[] }): Promise<void>;
  /** Counters summed over every day from `sinceDay` (inclusive). */
  sumSince(props: { sinceDay: string }): Promise<FindabilityRow[]>;
  /** Delete every day before `beforeDay`; returns the number of rows. */
  pruneBefore(props: { beforeDay: string }): Promise<number>;
  /** Delete everything; returns the number of rows. */
  clear(): Promise<number>;
}

function compareKeys(a: readonly string[], b: readonly string[]): number {
  for (const [index, value] of a.entries()) {
    const other = b[index] ?? "";
    if (value !== other) return value < other ? -1 : 1;
  }
  return 0;
}

/** The Postgres-backed store. */
export function createDbFindabilityStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): FindabilityStore {
  const t = schema.findabilityDaily;
  return {
    async increment({ day, rows }) {
      if (rows.length === 0) return;
      // One statement: rows are pre-merged per key (sanitizeCounters), so
      // ON CONFLICT never sees the same key twice in a statement. Sorted by
      // key so concurrent batches from several pods lock rows in the same
      // order and cannot deadlock each other.
      const ordered = rows.toSorted((a, b) =>
        compareKeys([a.metric, a.routeId, a.bucket], [b.metric, b.routeId, b.bucket]),
      );
      await db
        .insert(t)
        .values(ordered.map((row) => ({ day, ...row })))
        .onConflictDoUpdate({
          target: [t.day, t.metric, t.routeId, t.bucket],
          set: {
            count: sql`${t.count} + excluded.count`,
            totalMs: sql`${t.totalMs} + excluded.total_ms`,
          },
        });
    },

    async sumSince({ sinceDay }) {
      const rows = await db
        .select({
          metric: t.metric,
          routeId: t.routeId,
          bucket: t.bucket,
          count: sql<string>`sum(${t.count})`,
          totalMs: sql<string>`sum(${t.totalMs})`,
        })
        .from(t)
        .where(gte(t.day, sinceDay))
        .groupBy(t.metric, t.routeId, t.bucket);
      // Postgres returns SUM(bigint) as numeric -> string; convert once here.
      return rows.map((row) => ({
        metric: row.metric,
        routeId: row.routeId,
        bucket: row.bucket,
        count: Number(row.count),
        totalMs: Number(row.totalMs),
      }));
    },

    async pruneBefore({ beforeDay }) {
      const deleted = await db
        .delete(t)
        .where(lt(t.day, beforeDay))
        .returning({ day: t.day });
      return deleted.length;
    },

    async clear() {
      const deleted = await db.delete(t).returning({ day: t.day });
      return deleted.length;
    },
  };
}
