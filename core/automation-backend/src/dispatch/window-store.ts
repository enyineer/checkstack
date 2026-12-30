/**
 * Drizzle-backed implementation of `WindowStore` — the windowed-count / rate
 * trigger occurrence log. Kept thin: each method maps almost 1:1 to a DB
 * statement, mirroring `dwell-store.ts`.
 *
 * The append log is the source of truth. `recordAndCount` does the proven
 * "insert one row, then COUNT(*) within the trailing window" shape (relocated
 * from the former healthcheck flapping detector) so the gate is durable and
 * pod-independent: a unique key keeps one row per emission however often the
 * queue delivers it, and the COUNT is pure SQL so every pod computes the same
 * total.
 */
import { and, eq, gte, isNull, lt, lte, sql } from "drizzle-orm";
import type { SafeDatabase } from "@checkstack/backend-api";
import { withScopedTransaction } from "@checkstack/backend-api";

import { automationWindowEvents } from "../schema";
import type { RecordWindowInput, WindowStore } from "./types";

type Schema = { automationWindowEvents: typeof automationWindowEvents };

/** Build the `(automationId, triggerId, contextKey)` match predicate. */
function keyWhere(
  automationId: string,
  triggerId: string,
  contextKey: string | null,
) {
  return and(
    eq(automationWindowEvents.automationId, automationId),
    eq(automationWindowEvents.triggerId, triggerId),
    contextKey === null
      ? isNull(automationWindowEvents.contextKey)
      : eq(automationWindowEvents.contextKey, contextKey),
  );
}

export function createWindowStore(db: SafeDatabase<Schema>): WindowStore {
  return {
    async recordAndCount(input: RecordWindowInput): Promise<boolean> {
      const {
        automationId,
        triggerId,
        eventId,
        contextKey,
        dispatchKey,
        windowMinutes,
        threshold,
        refire,
      } = input;

      // The INSERT then COUNT run under one SET LOCAL search_path (a single
      // transaction) instead of two standalone scoped queries — the append
      // log stays the source of truth and the COUNT stays pure SQL, so the
      // cross-pod semantics are unchanged.
      const newCount = await withScopedTransaction({
        db,
        run: async (tx) => {
          // Occurrences of one key are recorded and counted one at a time.
          // Without this, deliveries that overlap each count only their own
          // row, and the crossing of the threshold is seen by none of them.
          await tx.execute(
            sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([
              "automation-window",
              automationId,
              triggerId,
              contextKey,
            ])}, 0))`,
          );

          // (1) Append the qualifying occurrence. The queue delivers an event
          // again when its listener failed half way: the unique key keeps one
          // row, and the count below then answers for the time of that row.
          const inserted = await tx
            .insert(automationWindowEvents)
            .values({
              automationId,
              triggerId,
              eventId,
              contextKey,
              dispatchKey,
              occurredAt: input.occurredAt,
            })
            .onConflictDoNothing({
              target: [
                automationWindowEvents.automationId,
                automationWindowEvents.dispatchKey,
              ],
            })
            .returning({ id: automationWindowEvents.id });
          let recordedAt: Date | undefined;
          if (inserted.length === 0 && dispatchKey !== undefined) {
            const [existing] = await tx
              .select({ occurredAt: automationWindowEvents.occurredAt })
              .from(automationWindowEvents)
              .where(
                and(
                  eq(automationWindowEvents.automationId, automationId),
                  eq(automationWindowEvents.dispatchKey, dispatchKey),
                ),
              );
            recordedAt = existing?.occurredAt;
          }
          const at = recordedAt ?? input.occurredAt;

          // (2) Count rows in the trailing window (inclusive of this
          // occurrence) — a pure DB read, identical on every pod.
          const result = await tx
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(automationWindowEvents)
            .where(
              and(
                keyWhere(automationId, triggerId, contextKey),
                gte(
                  automationWindowEvents.occurredAt,
                  new Date(at.getTime() - windowMinutes * 60_000),
                ),
                recordedAt === undefined
                  ? undefined
                  : lte(automationWindowEvents.occurredAt, recordedAt),
              ),
            );
          return result[0]?.count ?? 0;
        },
      });

      // (3) Apply the re-fire policy.
      //  - `every`: fire on every occurrence at/over the threshold.
      //  - `once`: fire only on the crossing edge (newCount === threshold);
      //    re-arms naturally as old rows age out and the count re-crosses.
      if (refire === "once") return newCount === threshold;
      return newCount >= threshold;
    },

    async sweepExpired(cutoff: Date): Promise<void> {
      await db
        .delete(automationWindowEvents)
        .where(lt(automationWindowEvents.occurredAt, cutoff));
    },

    async deleteForAutomation(automationId: string): Promise<void> {
      await db
        .delete(automationWindowEvents)
        .where(eq(automationWindowEvents.automationId, automationId));
    },
  };
}
