/**
 * Durable latches for outcome triggers with `behavior: first | all` (see the
 * `automation_target_latches` table). One row per `(automationId, triggerId)`
 * means "already fired for the current met period".
 *
 * The store is deliberately thin; the fire / re-arm decision lives in
 * {@link settleLatch}, which callers run under the per-trigger advisory lock
 * (`withLatchLock`) together with the aggregate evaluation it settles.
 */
import { and, eq, inArray } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";

import { automationTargetLatches } from "../schema";

export interface LatchRow {
  automationId: string;
  triggerId: string;
  fingerprint: string;
  latchedAt: Date;
  /** The delivery that fired, so its redelivery can fire (see `settleLatch`). */
  dispatchKey: string | null;
}

export interface LatchStore {
  find(args: {
    automationId: string;
    triggerId: string;
  }): Promise<LatchRow | undefined>;
  /**
   * `INSERT ... ON CONFLICT DO NOTHING`. True only when THIS call inserted the
   * row, so the insert is the atomic "fire" claim.
   */
  insertIfAbsent(args: {
    automationId: string;
    triggerId: string;
    fingerprint: string;
    dispatchKey?: string;
  }): Promise<boolean>;
  /** Delete one latch (re-arm). Idempotent. */
  delete(args: { automationId: string; triggerId: string }): Promise<void>;
  /**
   * Delete latches of an automation: the listed triggers, or every trigger
   * when `triggerIds` is omitted.
   */
  deleteForAutomation(args: {
    automationId: string;
    triggerIds?: ReadonlyArray<string>;
  }): Promise<void>;
  /** Every latch (the table holds at most one row per aggregate trigger). */
  listAll(): Promise<LatchRow[]>;
}

type Schema = { automationTargetLatches: typeof automationTargetLatches };

function keyWhere(automationId: string, triggerId: string) {
  return and(
    eq(automationTargetLatches.automationId, automationId),
    eq(automationTargetLatches.triggerId, triggerId),
  );
}

function memoryKey(automationId: string, triggerId: string): string {
  return `${automationId}\u0000${triggerId}`;
}

export function createLatchStore(db: SafeDatabase<Schema>): LatchStore {
  return {
    async find({ automationId, triggerId }) {
      const [row] = await db
        .select()
        .from(automationTargetLatches)
        .where(keyWhere(automationId, triggerId))
        .limit(1);
      return row;
    },

    async insertIfAbsent({ automationId, triggerId, fingerprint, dispatchKey }) {
      const inserted = await db
        .insert(automationTargetLatches)
        .values({ automationId, triggerId, fingerprint, dispatchKey })
        .onConflictDoNothing({
          target: [
            automationTargetLatches.automationId,
            automationTargetLatches.triggerId,
          ],
        })
        .returning({ triggerId: automationTargetLatches.triggerId });
      return inserted.length > 0;
    },

    async delete({ automationId, triggerId }) {
      await db
        .delete(automationTargetLatches)
        .where(keyWhere(automationId, triggerId));
    },

    async deleteForAutomation({ automationId, triggerIds }) {
      if (triggerIds?.length === 0) return;
      await db
        .delete(automationTargetLatches)
        .where(
          triggerIds
            ? and(
                eq(automationTargetLatches.automationId, automationId),
                inArray(automationTargetLatches.triggerId, [...triggerIds]),
              )
            : eq(automationTargetLatches.automationId, automationId),
        );
    },

    async listAll() {
      return db.select().from(automationTargetLatches);
    },
  };
}

/**
 * In-memory {@link LatchStore} with the same atomic insert semantics, for
 * tests (an `await` between the read and the insert keeps races observable).
 */
export function createInMemoryLatchStore(): LatchStore & {
  rows: Map<string, LatchRow>;
} {
  const rows = new Map<string, LatchRow>();
  const key = memoryKey;
  return {
    rows,
    async find({ automationId, triggerId }) {
      return rows.get(key(automationId, triggerId));
    },
    async insertIfAbsent({ automationId, triggerId, fingerprint, dispatchKey }) {
      await Promise.resolve();
      const k = key(automationId, triggerId);
      if (rows.has(k)) return false;
      rows.set(k, {
        automationId,
        triggerId,
        fingerprint,
        latchedAt: new Date(),
        dispatchKey: dispatchKey ?? null,
      });
      return true;
    },
    async delete({ automationId, triggerId }) {
      rows.delete(key(automationId, triggerId));
    },
    async deleteForAutomation({ automationId, triggerIds }) {
      for (const [k, row] of rows) {
        if (row.automationId !== automationId) continue;
        if (triggerIds && !triggerIds.includes(row.triggerId)) continue;
        rows.delete(k);
      }
    },
    async listAll() {
      return [...rows.values()];
    },
  };
}

/**
 * Settle a latch for an evaluated aggregate. Run it under the per-trigger
 * advisory lock, in the same critical section as the evaluation:
 *
 *   - a latch with another fingerprint is stale (the trigger changed): it is
 *     dropped first;
 *   - met: fire iff the insert inserted (already latched = already fired), or
 *     this very delivery latched it before and did not get to start its run (a
 *     run that did start is not started twice, see `dispatchKey`);
 *   - not met: delete the latch (re-arm), never fire.
 */
export async function settleLatch({
  store,
  automationId,
  triggerId,
  fingerprint,
  met,
  dispatchKey,
}: {
  store: LatchStore;
  automationId: string;
  triggerId: string;
  fingerprint: string;
  met: boolean;
  dispatchKey?: string;
}): Promise<{ fired: boolean }> {
  const existing = await store.find({ automationId, triggerId });
  if (existing && existing.fingerprint !== fingerprint) {
    await store.delete({ automationId, triggerId });
  }
  if (!met) {
    if (existing && existing.fingerprint === fingerprint) {
      await store.delete({ automationId, triggerId });
    }
    return { fired: false };
  }
  const fired = await store.insertIfAbsent({
    automationId,
    triggerId,
    fingerprint,
    dispatchKey,
  });
  if (fired || dispatchKey === undefined) return { fired };
  const latched = await store.find({ automationId, triggerId });
  return { fired: latched?.dispatchKey === dispatchKey };
}
