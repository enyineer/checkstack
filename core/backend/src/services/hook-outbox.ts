import { and, asc, inArray, isNull, lt, or, sql, eq } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { extractErrorMessage } from "@checkstack/common";
import type { OutboxExecutor } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import type { HookEventMeta } from "@checkstack/backend-api";
import { hookOutbox } from "../schema";
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as backendSchema from "../schema";

/** One claimed outbox row. */
export interface HookOutboxRow {
  id: number;
  hookId: string;
  queueId: string;
  payload: unknown;
  meta: HookEventMeta;
  attempts: number;
}

/** Storage behind the outbox (Postgres in production, a fake in unit tests). */
export interface HookOutboxStore {
  /** Record one event through `executor` (a transaction, or the database). */
  insert(args: {
    executor: OutboxExecutor;
    hookId: string;
    queueId: string;
    payload: unknown;
    meta: HookEventMeta;
  }): Promise<void>;
  /** Lease up to `limit` due rows; concurrent relays (any pod) never share one. */
  claim(args: { now: Date; leaseMs: number; limit: number }): Promise<HookOutboxRow[]>;
  markDispatched(args: { ids: number[]; now: Date }): Promise<void>;
  /** Release a failed row for a later retry (never given up). */
  markFailed(args: { id: number; attempts: number; error: string; now: Date }): Promise<void>;
  /** Delete rows dispatched before `before`. */
  prune(args: { before: Date }): Promise<void>;
}

/** Backoff before a failed row is retried: 1s, 2s, 4s ... capped at 5 minutes. */
export function outboxBackoffMs({ attempts }: { attempts: number }): number {
  return Math.min(5 * 60_000, 2 ** Math.max(0, attempts - 1) * 1000);
}

export function createPostgresHookOutboxStore({
  db,
}: {
  db: SafeDatabase<typeof backendSchema>;
}): HookOutboxStore {
  const o = hookOutbox;
  return {
    insert: async ({ executor, hookId, queueId, payload, meta }) => {
      const query: SQL = sql`INSERT INTO "hook_outbox" ("hook_id", "queue_id", "payload", "meta") VALUES (${hookId}, ${queueId}, ${JSON.stringify(payload)}::jsonb, ${JSON.stringify(meta)}::jsonb)`;
      await executor.execute(query);
    },

    claim: async ({ now, leaseMs, limit }) => {
      const due = db
        .select({ id: o.id })
        .from(o)
        .where(
          and(
            isNull(o.dispatchedAt),
            or(isNull(o.claimedUntil), lt(o.claimedUntil, now)),
          ),
        )
        .orderBy(asc(o.id))
        .limit(limit)
        .for("update", { skipLocked: true });
      const rows = await db
        .update(o)
        .set({
          claimedUntil: new Date(now.getTime() + leaseMs),
          attempts: sql`${o.attempts} + 1`,
        })
        .where(inArray(o.id, due))
        .returning();
      return rows
        .map((row) => ({
          id: row.id,
          hookId: row.hookId,
          queueId: row.queueId,
          payload: row.payload,
          meta: row.meta as HookEventMeta,
          attempts: row.attempts,
        }))
        .toSorted((a, b) => a.id - b.id);
    },

    markDispatched: async ({ ids, now }) => {
      if (ids.length === 0) return;
      await db
        .update(o)
        .set({ dispatchedAt: now, claimedUntil: null, lastError: null })
        .where(inArray(o.id, ids));
    },

    markFailed: async ({ id, attempts, error, now }) => {
      await db
        .update(o)
        .set({
          lastError: error.slice(0, 2000),
          claimedUntil: new Date(now.getTime() + outboxBackoffMs({ attempts })),
        })
        .where(eq(o.id, id));
    },

    prune: async ({ before }) => {
      await db.delete(o).where(and(lt(o.dispatchedAt, before)));
    },
  };
}

/**
 * Drains the outbox into the bus. Every pod runs one; rows are LEASED
 * (`FOR UPDATE SKIP LOCKED`), so each row is relayed by exactly one pod at a
 * time and a row whose holder crashed is taken again once its lease expires
 * (at least once: only a crash between the hand-over and the stamp relays a
 * row twice). A failing hand-over (the bus is down) leaves the row for a
 * retry with backoff; nothing is ever dropped.
 */
export function createHookOutboxRelay({
  store,
  deliver,
  logger,
  now = () => new Date(),
  intervalMs = 2000,
  leaseMs = 60_000,
  batchSize = 100,
  retainDispatchedMs = 24 * 60 * 60_000,
}: {
  store: HookOutboxStore;
  /** Hand one row to the bus; throws when the bus cannot take it. */
  deliver: (row: HookOutboxRow) => Promise<void>;
  logger: Pick<Logger, "warn" | "debug" | "error">;
  now?: () => Date;
  intervalMs?: number;
  leaseMs?: number;
  batchSize?: number;
  retainDispatchedMs?: number;
}) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let draining: Promise<void> | undefined;
  let lastPrune = 0;

  const drainOnce = async (): Promise<number> => {
    const rows = await store.claim({ now: now(), leaseMs, limit: batchSize });
    for (const row of rows) {
      try {
        await deliver(row);
        await store.markDispatched({ ids: [row.id], now: now() });
      } catch (error) {
        const message = extractErrorMessage(error);
        logger.warn(
          `Hook outbox: relaying ${row.hookId} (row ${row.id}, attempt ${row.attempts}) failed, will retry: ${message}`,
        );
        await store.markFailed({
          id: row.id,
          attempts: row.attempts,
          error: message,
          now: now(),
        });
      }
    }
    return rows.length;
  };

  /** Drain every due row (bounded), serialized within this pod. */
  const drain = (): Promise<void> => {
    draining ??= (async () => {
      try {
        for (let round = 0; round < 50; round++) {
          if ((await drainOnce()) < batchSize) break;
        }
        const t = now().getTime();
        if (t - lastPrune > 60 * 60_000) {
          lastPrune = t;
          await store.prune({ before: new Date(t - retainDispatchedMs) });
        }
      } catch (error) {
        logger.error(`Hook outbox relay failed: ${extractErrorMessage(error)}`);
      } finally {
        draining = undefined;
      }
    })();
    return draining;
  };

  return {
    drain,
    /** Wake the relay now (called right after a row was recorded). */
    kick: (): void => {
      if (timer) void drain();
    },
    start: (): void => {
      if (timer) return;
      timer = setInterval(() => void drain(), intervalMs);
      timer.unref?.();
      void drain();
    },
    stop: async (): Promise<void> => {
      if (timer) clearInterval(timer);
      timer = undefined;
      await draining;
    },
  };
}

export type HookOutboxRelay = ReturnType<typeof createHookOutboxRelay>;
