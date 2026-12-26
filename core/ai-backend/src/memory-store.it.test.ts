/**
 * Integration test (real Postgres) for the system-deleted cleanup of AI
 * memories. Gated behind `CHECKSTACK_IT=1`; connection from
 * `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { createAiMemoryStore, type AiMemoryStore } from "./memory-store";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

let testDb: TestDb<typeof schema>;
let store: AiMemoryStore;

describe.skipIf(!isIntegrationEnabled())("ai memory store (shared Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    store = createAiMemoryStore({ db: testDb.db });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query("TRUNCATE ai_memory");
  });

  it("deleteForSystem removes the system-scoped memories of that system only", async () => {
    await store.saveOrUpdate({ ownerId: "u1", scope: "system", systemId: "gone", recallHint: "alpha runbook", content: "a" });
    await store.saveOrUpdate({ ownerId: "u2", scope: "system", systemId: "gone", recallHint: "beta contacts", content: "b" });
    await store.saveOrUpdate({ ownerId: "u1", scope: "system", systemId: "kept", recallHint: "gamma notes", content: "c" });
    await store.saveOrUpdate({ ownerId: "u1", scope: "user", recallHint: "delta preference", content: "d" });

    const removed = await store.deleteForSystem({ systemId: "gone" });

    expect(removed).toBe(2);
    const left = await testDb.pool.query("SELECT system_id, scope FROM ai_memory ORDER BY system_id NULLS FIRST");
    expect(left.rows).toEqual([
      { system_id: null, scope: "user" },
      { system_id: "kept", scope: "system" },
    ]);
  });
});
