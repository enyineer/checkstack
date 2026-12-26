/**
 * Integration test (real Postgres) for the transactional hook outbox: the
 * event commits or rolls back WITH the write, a failing relay retries, and two
 * relays (two pods) deliver each row once. Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { SYSTEM_ACTOR } from "@checkstack/common";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import {
  createHookOutboxRelay,
  createPostgresHookOutboxStore,
  type HookOutboxRow,
} from "./hook-outbox";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("hook outbox (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let store: ReturnType<typeof createPostgresHookOutboxStore>;
  const logger = createMockLogger();
  const meta = { actor: SYSTEM_ACTOR };

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    store = createPostgresHookOutboxStore({ db: testDb.db });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  const pending = async () =>
    (await testDb.db.select().from(schema.hookOutbox)).filter((r) => r.dispatchedAt === null);

  it("a rolled-back write records no event; a committed one does", async () => {
    await testDb.db.execute(sql`CREATE TABLE IF NOT EXISTS widgets (id text primary key)`);
    await expect(
      testDb.db.transaction(async (tx) => {
        await tx.execute(sql`INSERT INTO widgets VALUES ('rolled-back')`);
        await store.insert({ executor: tx, hookId: "t.w.created", queueId: "t.w.created", payload: { ids: ["rolled-back"] }, meta });
        throw new Error("write failed");
      }),
    ).rejects.toThrow("write failed");
    expect(await pending()).toHaveLength(0);

    await testDb.db.transaction(async (tx) => {
      await tx.execute(sql`INSERT INTO widgets VALUES ('kept')`);
      await store.insert({ executor: tx, hookId: "t.w.created", queueId: "t.w.created", payload: { ids: ["kept"] }, meta });
    });
    const rows = await pending();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toEqual({ ids: ["kept"] });
    expect(rows[0]!.meta).toEqual(meta);
  });

  it("a failing hand-over is retried with the same row and delivered once the bus is back", async () => {
    let down = true;
    const delivered: number[] = [];
    let clock = Date.now();
    const relay = createHookOutboxRelay({
      store,
      logger,
      now: () => new Date(clock),
      deliver: async (row) => {
        if (down) throw new Error("bus down");
        delivered.push(row.id);
      },
    });
    await relay.drain();
    expect(delivered).toEqual([]);
    const [stuck] = await pending();
    expect(stuck!.attempts).toBe(1);
    expect(stuck!.lastError).toContain("bus down");
    down = false;
    clock += 10_000; // past the backoff
    await relay.drain();
    expect(delivered).toEqual([stuck!.id]);
    expect(await pending()).toHaveLength(0);
  });

  it("two relays on one table deliver every row exactly once", async () => {
    for (let i = 0; i < 40; i++) {
      await store.insert({ executor: testDb.db, hookId: "t.w.updated", queueId: "t.w.updated", payload: { i }, meta });
    }
    const delivered: number[] = [];
    const deliver = async (row: HookOutboxRow) => {
      await new Promise((r) => setTimeout(r, 2));
      delivered.push(row.id);
    };
    const podA = createHookOutboxRelay({ store, logger, deliver, batchSize: 7 });
    const podB = createHookOutboxRelay({ store, logger, deliver, batchSize: 7 });
    await Promise.all([podA.drain(), podB.drain()]);
    expect(delivered).toHaveLength(40);
    expect(new Set(delivered).size).toBe(40);
    expect(await pending()).toHaveLength(0);
  });

  it("prunes old dispatched rows", async () => {
    await store.prune({ before: new Date(Date.now() + 60_000) });
    expect(await testDb.db.select().from(schema.hookOutbox)).toHaveLength(0);
  });
});
