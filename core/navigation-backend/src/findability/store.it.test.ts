/**
 * Integration test (real Postgres) for the findability counter store. Pins the
 * SQL whose correctness is the risk: the upsert ADDS to an existing day's row
 * (so concurrent pods never overwrite each other), the window SUM converts
 * Postgres numerics back to numbers, and pruning is by day.
 *
 * Gated behind `CHECKSTACK_IT=1` (via `isIntegrationEnabled()`), so the
 * default unit lane skips it.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "../schema";
import { createDbFindabilityStore, type FindabilityStore } from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "drizzle",
);

describe.skipIf(!isIntegrationEnabled())(
  "findability store (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let store: FindabilityStore;

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      store = createDbFindabilityStore({ db: testDb.db });
    });

    afterAll(async () => {
      await testDb.dispose();
    });

    it("adds to existing counters, sums a window and prunes by day", async () => {
      const row = {
        metric: "reach_from_home",
        routeId: "catalog.home",
        bucket: "",
        count: 1,
        totalMs: 1500,
      };
      await Promise.all([
        store.increment({ day: "2026-01-01", rows: [row] }),
        store.increment({ day: "2026-01-01", rows: [row] }),
        store.increment({ day: "2026-01-02", rows: [{ ...row, count: 2, totalMs: 4000 }] }),
      ]);

      expect(await store.sumSince({ sinceDay: "2026-01-01" })).toEqual([
        { ...row, count: 4, totalMs: 7000 },
      ]);
      expect(await store.sumSince({ sinceDay: "2026-01-02" })).toEqual([
        { ...row, count: 2, totalMs: 4000 },
      ]);

      expect(await store.pruneBefore({ beforeDay: "2026-01-02" })).toBe(1);
      expect(await store.clear()).toBe(1);
      expect(await store.sumSince({ sinceDay: "2000-01-01" })).toEqual([]);
    });
  },
);
