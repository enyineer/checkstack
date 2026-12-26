/**
 * Integration test (real Postgres) of the check that keeps a delivery retry
 * from sending "down" after "recovered".
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { createThreadStore } from "./delivery-stores";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

describe.skipIf(!isIntegrationEnabled())("hasNewerMessage (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb.dispose();
  });

  const insert = async (row: { userId: string; threadKey: string; at: string }) => {
    const [stored] = await testDb.db
      .insert(schema.notifications)
      .values({ userId: row.userId, title: "t", body: "b", collapseKey: row.threadKey, createdAt: new Date(row.at) })
      .returning({ id: schema.notifications.id });
    if (!stored) throw new Error("not inserted");
    return stored.id;
  };

  it("sees only a later message of the same thread and person", async () => {
    const store = createThreadStore({ db: testDb.db });
    const down = await insert({ userId: "u1", threadKey: "a", at: "2026-01-01T00:00:00Z" });
    await insert({ userId: "u1", threadKey: "b", at: "2026-01-01T00:01:00Z" });
    await insert({ userId: "u2", threadKey: "a", at: "2026-01-01T00:01:00Z" });
    const ask = () => store.hasNewerMessage({ threadKey: "a", userId: "u1", notificationId: down });
    expect(await ask()).toBe(false);
    const recovered = await insert({ userId: "u1", threadKey: "a", at: "2026-01-01T00:02:00Z" });
    expect(await ask()).toBe(true);
    expect(
      await store.hasNewerMessage({ threadKey: "a", userId: "u1", notificationId: recovered }),
    ).toBe(false);
  });
});
