/**
 * The upgrade notice about `queued` mode reaches only instances it concerns.
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { automationUpgradeNotices } from "./upgrade-notices";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

let testDb: TestDb<typeof schema>;

describe.skipIf(!isIntegrationEnabled())("automation upgrade notices", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.db.delete(schema.automations);
  });

  const upgradedAt = new Date("2026-12-01T12:00:00Z");
  const before = new Date("2026-11-01T12:00:00Z");
  const after = new Date("2026-12-02T12:00:00Z");

  const store = (definition: Record<string, unknown>, createdAt: Date = before) =>
    testDb.db.insert(schema.automations).values({
      id: crypto.randomUUID(),
      name: "A",
      definition: definition as typeof schema.automations.$inferInsert.definition,
      createdAt,
    });
  const applies = () => automationUpgradeNotices({ db: testDb.db })[0]?.applies?.({ upgradedAt });

  it("says nothing without a queued automation that could run side by side", async () => {
    expect(await applies()).toBe(false);
    await store({ mode: "parallel", max_runs: 10 });
    await store({ mode: "queued", max_runs: 1 });
    await store({});
    expect(await applies()).toBe(false);
  });

  it("applies to a queued automation with a limit above 1", async () => {
    await store({ mode: "queued", max_runs: 10 });
    expect(await applies()).toBe(true);
  });

  it("applies to a queued automation stored without a limit, which defaulted to 10", async () => {
    await store({ mode: "queued" });
    expect(await applies()).toBe(true);
  });

  it("says nothing about an automation made after the upgrade, which already waits", async () => {
    await store({ mode: "queued", max_runs: 10 }, after);
    await store({ mode: "queued" }, after);
    expect(await applies()).toBe(false);
  });
});
