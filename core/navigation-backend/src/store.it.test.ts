/**
 * Integration test (real Postgres) for the navigation store. Pins the SQL
 * whose correctness is the risk: every query is scoped to (user_id, kind),
 * the upserts honor the composite primary key, and recent pruning happens in
 * the same transaction as the visit.
 *
 * Gated behind `CHECKSTACK_IT=1` (via `isIntegrationEnabled()`), so the
 * default unit lane skips it. See `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { navTargetKey, type NavTarget } from "@checkstack/navigation-common";
import * as schema from "./schema";
import { createDbNavigationStore, type NavigationStore } from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const page = (routeId: string): NavTarget => ({ kind: "page", routeId });

describe.skipIf(!isIntegrationEnabled())("navigation store (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let store: NavigationStore;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    store = createDbNavigationStore({ db: testDb.db });
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  const star = (userId: string, routeId: string, limit = 100) =>
    store.star({
      userId,
      key: navTargetKey({ target: page(routeId) }),
      target: page(routeId),
      label: routeId,
      limit,
    });

  it("scopes stars per user and keeps star idempotent", async () => {
    await star("it-a", "one");
    await star("it-a", "two");
    await star("it-b", "one");
    const again = await star("it-a", "one");
    expect(again.ok && again.row.position).toBe(0);

    const aRows = await store.listItems({ userId: "it-a", kind: "star" });
    const bRows = await store.listItems({ userId: "it-b", kind: "star" });
    expect(aRows.map((r) => r.key).toSorted()).toEqual(["p:one", "p:two"]);
    expect(bRows.map((r) => r.key)).toEqual(["p:one"]);
  });

  it("enforces the star limit", async () => {
    await star("it-cap", "a", 1);
    const rejected = await star("it-cap", "b", 1);
    expect(rejected).toEqual({ ok: false, reason: "limit" });
  });

  it("reorders only the caller's rows", async () => {
    await store.reorderStarred({ userId: "it-b", keys: ["p:two", "p:one"] });
    const aRows = await store.listItems({ userId: "it-a", kind: "star" });
    expect(aRows.find((r) => r.key === "p:one")?.position).toBe(0);
    await store.reorderStarred({ userId: "it-a", keys: ["p:two", "p:one"] });
    const reordered = await store.listItems({ userId: "it-a", kind: "star" });
    expect(reordered.find((r) => r.key === "p:two")?.position).toBe(0);
  });

  it("prunes recent visits to the limit in storage", async () => {
    for (let i = 0; i < 5; i++) {
      await store.recordVisit({
        userId: "it-r",
        key: `p:r${i}`,
        target: page(`r${i}`),
        label: `r${i}`,
        limit: 3,
      });
      // Distinct visit timestamps so "newest" is unambiguous.
      await Bun.sleep(5);
    }
    const rows = await store.listItems({ userId: "it-r", kind: "recent" });
    expect(rows.map((r) => r.key).toSorted()).toEqual(["p:r2", "p:r3", "p:r4"]);
  });

  it("stores preferences per user and deletes a user's state", async () => {
    expect(await store.getPreferences({ userId: "it-p" })).toBeUndefined();
    await store.setPreferences({
      userId: "it-p",
      update: { defaultEnvironmentId: "env" },
    });
    expect(
      await store.setPreferences({ userId: "it-p", update: {} }),
    ).toEqual({ defaultEnvironmentId: "env" });
    await store.deleteUser({ userId: "it-p" });
    await store.deleteUser({ userId: "it-a" });
    expect(await store.getPreferences({ userId: "it-p" })).toBeUndefined();
    expect(await store.listItems({ userId: "it-a", kind: "star" })).toEqual([]);
    expect(
      (await store.listItems({ userId: "it-b", kind: "star" })).length,
    ).toBe(1);
  });

  it("clears the default environment of everyone who chose a deleted one", async () => {
    for (const [userId, defaultEnvironmentId] of [["it-e1", "gone"], ["it-e2", "gone"], ["it-e3", "stays"]] as const) {
      await store.setPreferences({ userId, update: { defaultEnvironmentId } });
    }
    await store.forgetEnvironments({ ids: ["gone", "unused"] });
    await store.forgetEnvironments({ ids: [] });
    expect(await store.getPreferences({ userId: "it-e1" })).toEqual({ defaultEnvironmentId: null });
    expect(await store.getPreferences({ userId: "it-e2" })).toEqual({ defaultEnvironmentId: null });
    expect(await store.getPreferences({ userId: "it-e3" })).toEqual({ defaultEnvironmentId: "stays" });
  });
});
