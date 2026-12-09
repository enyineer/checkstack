import { count as countRows, eq, lte, lt, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  AnyUsageReportSchema,
  UsageReportingLevelSchema,
  type AnyUsageReport,
  type UsageReportingLevel,
} from "@checkstack/usage-reporting-common";
import * as schema from "./schema";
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
  incrementCounters(props: { day: string; rows: CounterIncrement[] }): Promise<void>;
  incrementErrors(props: { day: string; rows: ErrorIncrement[] }): Promise<void>;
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
      if (requested.length === 0) return;
      // The cap is soft across pods (a concurrent batch can overshoot by one
      // flush), which is fine for a bound meant to stop abuse.
      const [total] = await db
        .select({ n: countRows() })
        .from(counters)
        .where(eq(counters.day, day));
      let rows = requested;
      if (Number(total?.n ?? 0) + requested.length > MAX_COUNTER_KEYS_PER_DAY) {
        const stored = await db
          .select({ key: counters.key })
          .from(counters)
          .where(eq(counters.day, day));
        rows = selectWithinCap({
          rows: requested,
          keyOf: (row) => row.key,
          existingKeys: new Set(stored.map((row) => row.key)),
          cap: MAX_COUNTER_KEYS_PER_DAY,
        });
        if (rows.length === 0) return;
      }
      // Sorted by key so concurrent batches from several pods lock rows in the
      // same order and cannot deadlock; keys are unique per batch.
      const ordered = rows.toSorted((a, b) => a.key.localeCompare(b.key));
      await db
        .insert(counters)
        .values(ordered.map((row) => ({ day, key: row.key, count: row.count })))
        .onConflictDoUpdate({
          target: [counters.day, counters.key],
          set: { count: sql`${counters.count} + excluded.count` },
        });
    },

    async incrementErrors({ day, rows: requested }) {
      if (requested.length === 0) return;
      const [total] = await db
        .select({ n: countRows() })
        .from(errors)
        .where(eq(errors.day, day));
      let rows = requested;
      if (
        Number(total?.n ?? 0) + requested.length >
        MAX_ERROR_FINGERPRINTS_PER_DAY
      ) {
        const stored = await db.select().from(errors).where(eq(errors.day, day));
        rows = selectWithinCap({
          rows: requested,
          keyOf: errorRowKey,
          existingKeys: new Set(stored.map((row) => errorRowKey(row))),
          cap: MAX_ERROR_FINGERPRINTS_PER_DAY,
        });
        if (rows.length === 0) return;
      }
      const ordered = rows.toSorted((a, b) =>
        [a.kind, a.errorClass, a.locationHash, a.pluginId]
          .join("|")
          .localeCompare([b.kind, b.errorClass, b.locationHash, b.pluginId].join("|")),
      );
      await db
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
