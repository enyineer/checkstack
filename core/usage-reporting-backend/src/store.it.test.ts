/**
 * Integration test for the per-day key caps of the Postgres usage store
 * against a REAL Postgres. The caps are a count-then-insert, so only a real
 * database with concurrent connections can show that N pods writing at once
 * cannot push a day past its cap (the advisory lock in `store.ts`).
 *
 * Gated on CHECKSTACK_IT, like the other *.it.test.ts files; the pure cap
 * logic and the lock ordering are covered by `caps.test.ts` / `store.test.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
  type TestDbPool,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import {
  MAX_COUNTER_KEYS_PER_DAY,
  MAX_ERROR_FINGERPRINTS_PER_DAY,
} from "./caps";
import { DROPPED_KEY } from "./counter-keys";
import * as schema from "./schema";
import { createDbUsageStore } from "./store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);
const DAY = "2026-03-05";
const PODS = 6;

let testDb: TestDb<typeof schema>;
let admin: Pool;
let pods: TestDbPool<typeof schema>[] = [];

const podStore = ({ pod }: { pod: number }) =>
  createDbUsageStore({
    db: pods[pod]!.db,
  });

const keys = ({ prefix, count }: { prefix: string; count: number }) =>
  Array.from({ length: count }, (_, index) => ({
    key: `f:catalog.${prefix}${index}`,
    count: 1,
  }));

describe.skipIf(!isIntegrationEnabled())(
  "usage store per-day caps (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      admin = testDb.pool;
      // One connection pool per simulated pod.
      pods = Array.from({ length: PODS }, () => testDb.openPool({ max: 2 }));
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await admin.query(`TRUNCATE usage_counter_daily`);
      await admin.query(`TRUNCATE usage_error_daily`);
    });

    it("never exceeds the counter cap when several pods flush at once", async () => {
      // Each pod brings 1000 distinct new keys: 6000 against a cap of 2000.
      const results = await Promise.all(
        pods.map((_, pod) =>
          podStore({ pod }).incrementCounters({
            day: DAY,
            rows: keys({ prefix: `p${pod}_`, count: 1000 }),
          }),
        ),
      );
      const stored = await admin.query(
        `SELECT count(*)::int AS n FROM usage_counter_daily WHERE day = $1`,
        [DAY],
      );
      expect(stored.rows[0].n).toBe(MAX_COUNTER_KEYS_PER_DAY);
      const dropped = results.reduce((sum, result) => sum + result.dropped, 0);
      expect(dropped).toBe(PODS * 1000 - MAX_COUNTER_KEYS_PER_DAY);
    });

    it("never exceeds the error-fingerprint cap when several pods flush at once", async () => {
      const rows = ({ pod }: { pod: number }) =>
        Array.from({ length: 300 }, (_, index) => ({
          kind: "backend" as const,
          errorClass: "Error",
          locationHash: `${pod}${index.toString(16).padStart(15, "0")}`,
          pluginId: "catalog",
          count: 1,
        }));
      const results = await Promise.all(
        pods.map((_, pod) =>
          podStore({ pod }).incrementErrors({ day: DAY, rows: rows({ pod }) }),
        ),
      );
      const stored = await admin.query(
        `SELECT count(*)::int AS n FROM usage_error_daily WHERE day = $1`,
        [DAY],
      );
      expect(stored.rows[0].n).toBe(MAX_ERROR_FINGERPRINTS_PER_DAY);
      const dropped = results.reduce((sum, result) => sum + result.dropped, 0);
      expect(dropped).toBe(PODS * 300 - MAX_ERROR_FINGERPRINTS_PER_DAY);
    });

    it("keeps adding to stored keys and admits the dropped row on a full day", async () => {
      const store = podStore({ pod: 0 });
      await store.incrementCounters({
        day: DAY,
        rows: keys({ prefix: "k", count: MAX_COUNTER_KEYS_PER_DAY }),
      });
      const result = await store.incrementCounters({
        day: DAY,
        rows: [
          { key: "f:catalog.k0", count: 4 },
          { key: "f:catalog.brandnew", count: 1 },
          { key: DROPPED_KEY, count: 7 },
        ],
      });
      expect(result.dropped).toBe(1);
      const rows = await store.readCounters({ day: DAY });
      expect(rows.find((row) => row.key === "f:catalog.k0")?.count).toBe(5);
      expect(rows.find((row) => row.key === DROPPED_KEY)?.count).toBe(7);
      expect(rows.some((row) => row.key === "f:catalog.brandnew")).toBe(false);
    });
  },
);
