import { sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { EmitHookFn, OutboxExecutor } from "@checkstack/backend-api";

/**
 * Real-Postgres support for proving that a write and its transactional-outbox
 * event commit or roll back together.
 *
 * `hook_outbox` belongs to `core/backend`'s migrations, so a plugin's test
 * schema does not have it. {@link createHookOutboxTable} creates the same DDL
 * (core/backend/drizzle/0006_*.sql) in the throwaway schema, and
 * {@link createOutboxEmitHook} returns an `emitHook` that runs the very INSERT
 * the platform's outbox store runs, on the `tx` it is handed. Emitting without
 * a transaction throws, so a call site that forgets `tx` fails the test.
 */
export async function createHookOutboxTable({
  pool,
}: {
  pool: Pool;
}): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "hook_outbox" (
      "id" bigserial PRIMARY KEY NOT NULL,
      "hook_id" text NOT NULL,
      "queue_id" text NOT NULL,
      "payload" jsonb NOT NULL,
      "meta" jsonb NOT NULL,
      "created_at" timestamp DEFAULT now() NOT NULL,
      "claimed_until" timestamp,
      "attempts" integer DEFAULT 0 NOT NULL,
      "dispatched_at" timestamp,
      "last_error" text
    )`);
}

export interface OutboxEmitHook {
  emitHook: EmitHookFn;
  /** Make the NEXT emissions throw after their row was inserted (forces a rollback). */
  failAfterInsert(args: { enabled: boolean }): void;
}

export function createOutboxEmitHook(): OutboxEmitHook {
  let failAfterInsert = false;
  const emitHook = (async ({
    hook,
    payload,
    tx,
  }: {
    hook: { id: string };
    payload: unknown;
    tx?: OutboxExecutor;
  }) => {
    if (!tx) throw new Error("emitted without the write's transaction");
    await tx.execute(
      sql`INSERT INTO "hook_outbox" ("hook_id", "queue_id", "payload", "meta") VALUES (${hook.id}, ${hook.id}, ${JSON.stringify(payload)}::jsonb, ${"{}"}::jsonb)`,
    );
    if (failAfterInsert) throw new Error("fails after the outbox insert");
  }) as unknown as EmitHookFn;
  return {
    emitHook,
    failAfterInsert: ({ enabled }) => {
      failAfterInsert = enabled;
    },
  };
}

export interface OutboxRow {
  hook_id: string;
  payload: { resourceType: string; ids: string[]; changedFields?: string[] };
}

/** Every row in `hook_outbox`, oldest first. */
export async function readHookOutbox({
  pool,
}: {
  pool: Pool;
}): Promise<OutboxRow[]> {
  const result = await pool.query<OutboxRow>(
    `SELECT hook_id, payload FROM hook_outbox ORDER BY id`,
  );
  return result.rows;
}
