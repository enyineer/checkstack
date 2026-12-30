import { and, eq, inArray, lte, or } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import type { StoredAck, StoredSnooze } from "./aggregate";

/** Durable ack/snooze state (shared Postgres: every pod reads the same rows). */
export interface TriageAckStore {
  listAcks(): Promise<Map<string, StoredAck>>;
  upsertAck(args: {
    systemId: string;
    userId: string;
    userName: string;
    fingerprint: string;
    note: string | null;
    at: Date;
  }): Promise<StoredAck>;
  deleteAcks(args: { systemIds: string[] }): Promise<void>;
  /**
   * Delete acknowledgements that were judged stale, each only while it is still
   * the one that was judged: a newer one of the same system stays.
   */
  deleteJudgedAcks(args: {
    acks: ReadonlyArray<{
      systemId: string;
      ack: Pick<StoredAck, "fingerprint" | "at">;
    }>;
  }): Promise<void>;
  listSnoozes(args: { userId: string }): Promise<Map<string, StoredSnooze>>;
  upsertSnooze(args: {
    userId: string;
    systemId: string;
    until: Date;
    fingerprint: string;
  }): Promise<void>;
  deleteSnooze(args: { userId: string; systemId: string }): Promise<void>;
  deleteExpiredSnoozes(args: { now: Date }): Promise<void>;
  deleteForUser(args: { userId: string }): Promise<void>;
  /** Drop a deleted system's acknowledgement and every user's snooze of it. */
  deleteForSystem(args: { systemId: string }): Promise<void>;
  /** Number of rows removed, so the sweep can report what it cleaned. */
  deleteStaleSnoozes(args: { now: Date }): Promise<number>;
}

export function createTriageAckStore({
  db,
}: {
  db: SafeDatabase<typeof schema>;
}): TriageAckStore {
  const toAck = (row: typeof schema.triageAcknowledgements.$inferSelect) => ({
    byUserId: row.ackedByUserId,
    byName: row.ackedByName,
    at: row.ackedAt.toISOString(),
    note: row.note,
    fingerprint: row.fingerprint,
  });

  return {
    // The table holds at most one row per system with a CURRENT problem
    // (rows are deleted when the system recovers), so a full read is small.
    async listAcks() {
      const rows = await db.select().from(schema.triageAcknowledgements);
      return new Map(rows.map((row) => [row.systemId, toAck(row)]));
    },

    async upsertAck({ systemId, userId, userName, fingerprint, note, at }) {
      const values = {
        systemId,
        ackedByUserId: userId,
        ackedByName: userName,
        ackedAt: at,
        fingerprint,
        note,
      };
      await db
        .insert(schema.triageAcknowledgements)
        .values(values)
        .onConflictDoUpdate({
          target: schema.triageAcknowledgements.systemId,
          set: {
            ackedByUserId: userId,
            ackedByName: userName,
            ackedAt: at,
            fingerprint,
            note,
          },
        });
      return toAck(values);
    },

    async deleteAcks({ systemIds }) {
      if (systemIds.length === 0) return;
      await db
        .delete(schema.triageAcknowledgements)
        .where(inArray(schema.triageAcknowledgements.systemId, systemIds));
    },

    async deleteJudgedAcks({ acks }) {
      if (acks.length === 0) return;
      const t = schema.triageAcknowledgements;
      await db
        .delete(t)
        .where(
          or(
            ...acks.map(({ systemId, ack }) =>
              and(
                eq(t.systemId, systemId),
                eq(t.fingerprint, ack.fingerprint),
                eq(t.ackedAt, new Date(ack.at)),
              ),
            ),
          ),
        );
    },

    async listSnoozes({ userId }) {
      const rows = await db
        .select()
        .from(schema.triageSnoozes)
        .where(eq(schema.triageSnoozes.userId, userId));
      return new Map(
        rows.map((row) => [
          row.systemId,
          { until: row.until.toISOString(), fingerprint: row.fingerprint },
        ]),
      );
    },

    async upsertSnooze({ userId, systemId, until, fingerprint }) {
      await db
        .insert(schema.triageSnoozes)
        .values({ userId, systemId, until, fingerprint })
        .onConflictDoUpdate({
          target: [schema.triageSnoozes.userId, schema.triageSnoozes.systemId],
          set: { until, fingerprint, createdAt: new Date() },
        });
    },

    async deleteSnooze({ userId, systemId }) {
      await db
        .delete(schema.triageSnoozes)
        .where(
          and(
            eq(schema.triageSnoozes.userId, userId),
            eq(schema.triageSnoozes.systemId, systemId),
          ),
        );
    },

    async deleteExpiredSnoozes({ now }) {
      await db
        .delete(schema.triageSnoozes)
        .where(lte(schema.triageSnoozes.until, now));
    },

    async deleteForSystem({ systemId }) {
      await db
        .delete(schema.triageAcknowledgements)
        .where(eq(schema.triageAcknowledgements.systemId, systemId));
      await db
        .delete(schema.triageSnoozes)
        .where(eq(schema.triageSnoozes.systemId, systemId));
    },

    async deleteStaleSnoozes({ now }) {
      const rows = await db
        .delete(schema.triageSnoozes)
        .where(lte(schema.triageSnoozes.until, now))
        .returning({ userId: schema.triageSnoozes.userId });
      return rows.length;
    },

    async deleteForUser({ userId }) {
      await db
        .delete(schema.triageSnoozes)
        .where(eq(schema.triageSnoozes.userId, userId));
    },
  };
}
