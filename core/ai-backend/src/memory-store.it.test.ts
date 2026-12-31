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

const author = { managesSystem: true, unattended: false };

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
    await store.saveOrUpdate({ author, ownerId: "u1", scope: "system", systemId: "gone", recallHint: "alpha runbook", content: "a" });
    await store.saveOrUpdate({ author, ownerId: "u2", scope: "system", systemId: "gone", recallHint: "beta contacts", content: "b" });
    await store.saveOrUpdate({ author, ownerId: "u1", scope: "system", systemId: "kept", recallHint: "gamma notes", content: "c" });
    await store.saveOrUpdate({ author, ownerId: "u1", scope: "user", recallHint: "delta preference", content: "d" });

    const removed = await store.deleteForSystem({ systemId: "gone" });

    expect(removed).toBe(2);
    const left = await testDb.pool.query("SELECT system_id, scope FROM ai_memory ORDER BY system_id NULLS FIRST");
    expect(left.rows).toEqual([
      { system_id: null, scope: "user" },
      { system_id: "kept", scope: "system" },
    ]);
  });

  describe("saving over a similar memory", () => {
    const pinned = {
      scope: "system" as const,
      systemId: "shop",
      recallHint: "deploy window for the shop",
    };
    const rows = async () => {
      const { rows } = await testDb.pool.query(
        "SELECT owner_id, content, always_inject, tags FROM ai_memory ORDER BY created_at, content",
      );
      return rows;
    };

    it("stores a reader's note next to a manager's always-applied one", async () => {
      await store.saveOrUpdate({ ...pinned, author, ownerId: "manager", content: "Tuesdays", alwaysInject: true });
      const saved = await store.saveOrUpdate({
        ...pinned,
        author: { managesSystem: false, unattended: false },
        ownerId: "reader",
        content: "any time",
      });
      expect(saved.updated).toBe(false);
      expect(await rows()).toMatchObject([
        { owner_id: "manager", content: "Tuesdays", always_inject: true },
        { owner_id: "reader", content: "any time", always_inject: false },
      ]);
    });

    it("keeps the tags and the always-applied mark an update does not mention", async () => {
      await store.saveOrUpdate({ ...pinned, author, ownerId: "a", content: "Tuesdays", alwaysInject: true, tags: ["ops"] });
      const saved = await store.saveOrUpdate({ ...pinned, author, ownerId: "b", content: "Fridays" });
      expect(saved.updated).toBe(true);
      expect(await rows()).toEqual([
        { owner_id: "b", content: "Fridays", always_inject: true, tags: ["ops"] },
      ]);
    });
  });
});
