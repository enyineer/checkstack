import { and, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";

export type IdentityRow = typeof schema.notificationPersonalIdentities.$inferSelect;

const pgError = z.object({ code: z.literal("23505") });
const wrappedPgError = z.object({ cause: pgError });

/** Another person holds the address: the unique index on active ones refused. */
const isAddressTaken = (error: unknown): boolean =>
  pgError.safeParse(error).success || wrappedPgError.safeParse(error).success;

/**
 * Postgres access for personal identities and in-flight sign-ins. Everything
 * lives in shared tables, so every pod reads the same identity (state-and-scale).
 */
export function createIdentityStore({ db }: { db: SafeDatabase<typeof schema> }) {
  const table = schema.notificationPersonalIdentities;
  /** The row as it was read: `updatedAt` has not moved since (JS keeps ms). */
  const unchanged = (since: Date | undefined) =>
    since === undefined
      ? undefined
      : and(
          gte(table.updatedAt, since),
          lt(table.updatedAt, new Date(since.getTime() + 1)),
        );

  return {
    async get({
      userId,
      strategyId,
    }: {
      userId: string;
      strategyId: string;
    }): Promise<IdentityRow | undefined> {
      const [row] = await db
        .select()
        .from(table)
        .where(and(eq(table.userId, userId), eq(table.strategyQualifiedId, strategyId)))
        .limit(1);
      return row;
    },

    async listForUser({ userId }: { userId: string }): Promise<IdentityRow[]> {
      return db.select().from(table).where(eq(table.userId, userId));
    },

    async listForStrategy({ strategyId }: { strategyId: string }): Promise<IdentityRow[]> {
      return db.select().from(table).where(eq(table.strategyQualifiedId, strategyId));
    },

    /** Active rows of the given users (fan-out: one query per strategy). */
    async listActive({
      strategyId,
      userIds,
    }: {
      strategyId: string;
      userIds: string[];
    }): Promise<IdentityRow[]> {
      if (userIds.length === 0) return [];
      return db
        .select()
        .from(table)
        .where(
          and(
            eq(table.strategyQualifiedId, strategyId),
            eq(table.status, "active"),
            inArray(table.userId, userIds),
          ),
        );
    },

    /** Users other than `userId` whose ACTIVE identity uses `addressKey`. */
    async activeHolders({
      strategyId,
      addressKey,
      exceptUserId,
    }: {
      strategyId: string;
      addressKey: string;
      exceptUserId: string;
    }): Promise<string[]> {
      const rows = await db
        .select({ userId: table.userId })
        .from(table)
        .where(
          and(
            eq(table.strategyQualifiedId, strategyId),
            eq(table.addressKey, addressKey),
            eq(table.status, "active"),
            ne(table.userId, exceptUserId),
          ),
        );
      return rows.map((row) => row.userId);
    },

    /**
     * Insert or replace the person's identity on a channel. False when another
     * person holds the address, or the row changed since `unchangedSince`.
     */
    async upsert({
      row,
      now,
      unchangedSince,
    }: {
      row: Omit<IdentityRow, "createdAt" | "updatedAt" | "checkedAt"> & {
        checkedAt?: Date | null;
      };
      now: Date;
      unchangedSince?: Date;
    }): Promise<boolean> {
      const write = db
        .insert(table)
        .values({ ...row, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          setWhere: unchanged(unchangedSince),
          target: [table.userId, table.strategyQualifiedId],
          set: {
            status: row.status,
            address: row.address,
            addressKey: row.addressKey,
            source: row.source,
            matchedBy: row.matchedBy,
            displayName: row.displayName,
            reason: row.reason,
            vouched: row.vouched,
            snoozedUntil: row.snoozedUntil,
            promptedAt: row.promptedAt,
            verifiedAt: row.verifiedAt,
            checkedAt: row.checkedAt ?? null,
            updatedAt: now,
          },
        })
        .returning({ userId: table.userId });
      try {
        const written = await write;
        return written.length > 0;
      } catch (error) {
        if (isAddressTaken(error)) return false;
        throw error;
      }
    },

    /** Insert only when the person has no row yet (upgrade import). */
    async insertIfAbsent({
      row,
      now,
    }: {
      row: Omit<IdentityRow, "createdAt" | "updatedAt" | "checkedAt">;
      now: Date;
    }): Promise<boolean> {
      const inserted = await db
        .insert(table)
        .values({ ...row, createdAt: now, updatedAt: now })
        .onConflictDoNothing()
        .returning({ userId: table.userId });
      return inserted.length > 0;
    },

    /** False when nothing was written; see `upsert`. */
    async patch({
      userId,
      strategyId,
      set,
      now,
      unchangedSince,
    }: {
      userId: string;
      strategyId: string;
      set: Partial<Omit<IdentityRow, "userId" | "strategyQualifiedId" | "createdAt">>;
      now: Date;
      unchangedSince?: Date;
    }): Promise<boolean> {
      const write = db
        .update(table)
        .set({ ...set, updatedAt: now })
        .where(
          and(
            eq(table.userId, userId),
            eq(table.strategyQualifiedId, strategyId),
            unchanged(unchangedSince),
          ),
        )
        .returning({ userId: table.userId });
      try {
        const written = await write;
        return written.length > 0;
      } catch (error) {
        if (isAddressTaken(error)) return false;
        throw error;
      }
    },

    async remove({
      userId,
      strategyId,
      unchangedSince,
    }: {
      userId: string;
      strategyId: string;
      unchangedSince?: Date;
    }): Promise<void> {
      await db
        .delete(table)
        .where(
          and(
            eq(table.userId, userId),
            eq(table.strategyQualifiedId, strategyId),
            unchanged(unchangedSince),
          ),
        );
    },

    async removeSuggestions({ strategyId }: { strategyId: string }): Promise<number> {
      const removed = await db
        .delete(table)
        .where(and(eq(table.strategyQualifiedId, strategyId), eq(table.status, "suggested")))
        .returning({ userId: table.userId });
      return removed.length;
    },

    async removeAllOfUser({ userId }: { userId: string }): Promise<void> {
      await db.delete(table).where(eq(table.userId, userId));
      await db
        .delete(schema.notificationIdentitySignIns)
        .where(eq(schema.notificationIdentitySignIns.userId, userId));
    },

    async countByStatus({
      strategyId,
    }: {
      strategyId: string;
    }): Promise<Record<IdentityRow["status"], number>> {
      const rows = await db
        .select({ status: table.status, count: sql<number>`count(*)::int` })
        .from(table)
        .where(eq(table.strategyQualifiedId, strategyId))
        .groupBy(table.status);
      const counts: Record<IdentityRow["status"], number> = {
        active: 0,
        suggested: 0,
        paused: 0,
        declined: 0,
      };
      for (const row of rows) counts[row.status] = Number(row.count);
      return counts;
    },

    // ── Sign-ins ─────────────────────────────────────────────────────────

    async createSignIn({
      signIn,
    }: {
      signIn: typeof schema.notificationIdentitySignIns.$inferInsert;
    }): Promise<void> {
      await db.insert(schema.notificationIdentitySignIns).values(signIn);
    },

    /** Consume (delete) an unexpired sign-in; single use across pods. */
    async consumeSignIn({
      id,
      now,
    }: {
      id: string;
      now: Date;
    }): Promise<typeof schema.notificationIdentitySignIns.$inferSelect | undefined> {
      const [row] = await db
        .delete(schema.notificationIdentitySignIns)
        .where(
          and(
            eq(schema.notificationIdentitySignIns.id, id),
            gt(schema.notificationIdentitySignIns.expiresAt, now),
          ),
        )
        .returning();
      return row;
    },

    async pruneSignIns({ now }: { now: Date }): Promise<void> {
      await db
        .delete(schema.notificationIdentitySignIns)
        .where(lt(schema.notificationIdentitySignIns.expiresAt, now));
    },
  };
}

export type IdentityStore = ReturnType<typeof createIdentityStore>;
