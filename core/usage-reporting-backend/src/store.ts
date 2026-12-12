import { count as countRows, eq, lte, lt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  AnyUsageReportSchema,
  UsageReportingLevelSchema,
  type AnyUsageReport,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";
import * as schema from "./schema";
import { DROPPED_KEY } from "./counter-keys";
import type { StoredCounter, StoredError } from "./report-builder";
import {
  MAX_COUNTER_KEYS_PER_DAY,
  MAX_ERROR_FINGERPRINTS_PER_DAY,
  selectWithinCap,
} from "./caps";

/** The identity of an error row within a day. */
export const errorRowKey = (row: {
  kind: string;
  errorClass: string;
  locationHash: string;
  pluginId: string;
}): string =>
  [row.kind, row.errorClass, row.locationHash, row.pluginId].join("|");

/** The single consent/report row, in domain types. */
export interface UsageState {
  level: UsageReportingLevel | undefined;
  decidedAt: Date | undefined;
  acknowledgedSchemaVersion: number | undefined;
  declinedAtMajor: number | undefined;
  installationId: string;
  lastReportAt: Date | undefined;
  /** May be an older schema version after an upgrade. */
  lastReportPayload: AnyUsageReport | undefined;
  lastReportStatus: string | undefined;
}

export interface CounterIncrement {
  key: string;
  count: number;
}

export type ErrorIncrement = StoredError;

/** What a write left out. */
export interface IncrementResult {
  /** Distinct new keys refused because the day was at its cap. */
  dropped: number;
}

const NOTHING_DROPPED: IncrementResult = { dropped: 0 };

const COUNTER_CAP_EXEMPT_KEYS: ReadonlySet<string> = new Set([DROPPED_KEY]);

/**
 * Serialize cap checks per table and day across every pod. A cap is a
 * count-then-insert, which two pods can interleave (both see room, both
 * insert) under READ COMMITTED; a transaction-scoped advisory lock on
 * `(table, day)` makes the check and the insert one critical section. The
 * lock is released at commit, and only writers of the same day contend.
 */
export const capLockKey = ({
  table,
  day,
}: {
  table: "counters" | "errors";
  day: string;
}): string => `usage-reporting:${table}:${day}`;

/**
 * Persistence for usage reporting: the consent row plus daily counters in the
 * plugin's own Postgres tables, shared by every pod.
 */
export interface UsageStore {
  /**
   * The state row, created with `newInstallationId` on first use. Race-safe
   * across pods: the first insert wins and every caller reads that id back.
   */
  ensureState(props: { newInstallationId: string }): Promise<UsageState>;
  saveDecision(props: {
    level: UsageReportingLevel;
    decidedAt: Date;
    acknowledgedSchemaVersion: number;
    declinedAtMajor: number | undefined;
  }): Promise<void>;
  saveLastReport(props: {
    at: Date;
    payload: AnyUsageReport | undefined;
    status: string;
  }): Promise<void>;
  /**
   * Add to the day's counters. Distinct new keys beyond the per-day cap are
   * dropped (the cap is enforced atomically, so N pods cannot exceed it) and
   * their number is returned. `DROPPED_KEY` is exempt from the cap.
   */
  incrementCounters(props: {
    day: string;
    rows: CounterIncrement[];
  }): Promise<IncrementResult>;
  /** As `incrementCounters`, for error fingerprints. */
  incrementErrors(props: {
    day: string;
    rows: ErrorIncrement[];
  }): Promise<IncrementResult>;
  readCounters(props: { day: string }): Promise<StoredCounter[]>;
  readErrors(props: { day: string }): Promise<StoredError[]>;
  /** Delete every counter and error row of `day` and earlier (sent or stale). */
  deleteUpTo(props: { day: string }): Promise<void>;
  /** Delete every row strictly before `day`; returns the rows removed. */
  pruneBefore(props: { day: string }): Promise<number>;
}

const SINGLETON = "singleton";

function toState(row: typeof schema.usageReportingState.$inferSelect): UsageState {
  const level = UsageReportingLevelSchema.safeParse(row.level);
  const payload = AnyUsageReportSchema.safeParse(row.lastReportPayload);
  return {
    level: level.success ? level.data : undefined,
    decidedAt: row.decidedAt ?? undefined,
    acknowledgedSchemaVersion: row.acknowledgedSchemaVersion ?? undefined,
    declinedAtMajor: row.declinedAtMajor ?? undefined,
    installationId: row.installationId,
    lastReportAt: row.lastReportAt ?? undefined,
    lastReportPayload: payload.success ? payload.data : undefined,
    lastReportStatus: row.lastReportStatus ?? undefined,
  };
}

/** The Postgres-backed store. */
export function createDbUsageStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): UsageStore {
  const state = schema.usageReportingState;
  const counters = schema.usageCounterDaily;
  const errors = schema.usageErrorDaily;

  return {
    async ensureState({ newInstallationId }) {
      await db
        .insert(state)
        .values({ id: SINGLETON, installationId: newInstallationId })
        .onConflictDoNothing();
      const [row] = await db
        .select()
        .from(state)
        .where(eq(state.id, SINGLETON))
        .limit(1);
      if (!row) throw new Error("usage reporting state row is missing");
      return toState(row);
    },

    async saveDecision({
      level,
      decidedAt,
      acknowledgedSchemaVersion,
      declinedAtMajor,
    }) {
      await db
        .update(state)
        .set({
          level,
          decidedAt,
          acknowledgedSchemaVersion,
          declinedAtMajor: declinedAtMajor ?? null,
        })
        .where(eq(state.id, SINGLETON));
    },

    async saveLastReport({ at, payload, status }) {
      await db
        .update(state)
        .set({
          lastReportAt: at,
          lastReportPayload: payload ?? null,
          lastReportStatus: status,
        })
        .where(eq(state.id, SINGLETON));
    },

    async incrementCounters({ day, rows: requested }) {
      if (requested.length === 0) return NOTHING_DROPPED;
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${capLockKey({ table: "counters", day })}, 0))`,
        );
        const [total] = await tx
          .select({ n: countRows() })
          .from(counters)
          .where(eq(counters.day, day));
        let rows = requested;
        if (Number(total?.n ?? 0) + requested.length > MAX_COUNTER_KEYS_PER_DAY) {
          const stored = await tx
            .select({ key: counters.key })
            .from(counters)
            .where(eq(counters.day, day));
          rows = selectWithinCap({
            rows: requested,
            keyOf: (row) => row.key,
            existingKeys: new Set(stored.map((row) => row.key)),
            cap: MAX_COUNTER_KEYS_PER_DAY,
            exemptKeys: COUNTER_CAP_EXEMPT_KEYS,
          });
        }
        const dropped = requested.length - rows.length;
        if (rows.length === 0) return { dropped };
        // Sorted by key so concurrent batches lock rows in the same order.
        const ordered = rows.toSorted((a, b) => a.key.localeCompare(b.key));
        await tx
          .insert(counters)
          .values(ordered.map((row) => ({ day, key: row.key, count: row.count })))
          .onConflictDoUpdate({
            target: [counters.day, counters.key],
            set: { count: sql`${counters.count} + excluded.count` },
          });
        return { dropped };
      });
    },

    async incrementErrors({ day, rows: requested }) {
      if (requested.length === 0) return NOTHING_DROPPED;
      return db.transaction(async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${capLockKey({ table: "errors", day })}, 0))`,
        );
        const [total] = await tx
          .select({ n: countRows() })
          .from(errors)
          .where(eq(errors.day, day));
        let rows = requested;
        if (
          Number(total?.n ?? 0) + requested.length >
          MAX_ERROR_FINGERPRINTS_PER_DAY
        ) {
          const stored = await tx.select().from(errors).where(eq(errors.day, day));
          rows = selectWithinCap({
            rows: requested,
            keyOf: errorRowKey,
            existingKeys: new Set(stored.map((row) => errorRowKey(row))),
            cap: MAX_ERROR_FINGERPRINTS_PER_DAY,
          });
        }
        const dropped = requested.length - rows.length;
        if (rows.length === 0) return { dropped };
        const ordered = rows.toSorted((a, b) =>
          errorRowKey(a).localeCompare(errorRowKey(b)),
        );
        await tx
          .insert(errors)
          .values(ordered.map((row) => ({ day, ...row })))
          .onConflictDoUpdate({
            target: [
              errors.day,
              errors.kind,
              errors.errorClass,
              errors.locationHash,
              errors.pluginId,
            ],
            set: { count: sql`${errors.count} + excluded.count` },
          });
        return { dropped };
      });
    },

    async readCounters({ day }) {
      const rows = await db
        .select({ key: counters.key, count: counters.count })
        .from(counters)
        .where(eq(counters.day, day));
      return rows.map((row) => ({ key: row.key, count: Number(row.count) }));
    },

    async readErrors({ day }) {
      const rows = await db.select().from(errors).where(eq(errors.day, day));
      return rows.flatMap((row) =>
        row.kind === "backend" || row.kind === "frontend"
          ? [
              {
                kind: row.kind,
                errorClass: row.errorClass,
                locationHash: row.locationHash,
                pluginId: row.pluginId,
                count: Number(row.count),
              },
            ]
          : [],
      );
    },

    async deleteUpTo({ day }) {
      await db.delete(counters).where(lte(counters.day, day));
      await db.delete(errors).where(lte(errors.day, day));
    },

    async pruneBefore({ day }) {
      const a = await db
        .delete(counters)
        .where(lt(counters.day, day))
        .returning({ day: counters.day });
      const b = await db
        .delete(errors)
        .where(lt(errors.day, day))
        .returning({ day: errors.day });
      return a.length + b.length;
    },
  };
}
