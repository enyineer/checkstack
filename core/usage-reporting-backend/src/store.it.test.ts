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
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  MAX_COUNTER_KEYS_PER_DAY,
  MAX_ERROR_FINGERPRINTS_PER_DAY,
} from "./caps";
import { DROPPED_KEY } from "./counter-keys";
import * as schema from "./schema";
import { createDbUsageStore } from "./store";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";
const SCHEMA = "usage_reporting_it_caps";
const DAY = "2026-03-05";
const PODS = 6;

let admin: Pool;
let pools: Pool[] = [];

const podStore = ({ pod }: { pod: number }) =>
  createDbUsageStore({
    db: drizzle(pools[pod]!, { schema }) as unknown as SafeDatabase<typeof schema>,
  });

const keys = ({ prefix, count }: { prefix: string; count: number }) =>
  Array.from({ length: count }, (_, index) => ({
    key: `f:catalog.${prefix}${index}`,
    count: 1,
  }));

describe.skipIf(!process.env.CHECKSTACK_IT)(
  "usage store per-day caps (shared Postgres)",
  () => {
    beforeAll(async () => {
      admin = new Pool({ connectionString: PG_URL });
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
      await admin.query(
        `CREATE TABLE "${SCHEMA}".usage_counter_daily (
          day date NOT NULL, key text NOT NULL, count bigint NOT NULL DEFAULT 0,
          PRIMARY KEY (day, key))`,
      );
      await admin.query(
        `CREATE TABLE "${SCHEMA}".usage_error_daily (
          day date NOT NULL, kind text NOT NULL, error_class text NOT NULL,
          location_hash text NOT NULL, plugin_id text NOT NULL,
          count bigint NOT NULL DEFAULT 0,
          PRIMARY KEY (day, kind, error_class, location_hash, plugin_id))`,
      );
      // One connection pool per simulated pod.
      pools = Array.from(
        { length: PODS },
        () =>
          new Pool({
            connectionString: PG_URL,
            options: `-c search_path=${SCHEMA}`,
            max: 2,
          }),
      );
    });

    afterAll(async () => {
      await Promise.all(pools.map((pool) => pool.end()));
      await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
      await admin.end();
    });

    beforeEach(async () => {
      await admin.query(`TRUNCATE "${SCHEMA}".usage_counter_daily`);
      await admin.query(`TRUNCATE "${SCHEMA}".usage_error_daily`);
    });

    it("never exceeds the counter cap when several pods flush at once", async () => {
      // Each pod brings 1000 distinct new keys: 6000 against a cap of 2000.
      const results = await Promise.all(
        pools.map((_, pod) =>
          podStore({ pod }).incrementCounters({
            day: DAY,
            rows: keys({ prefix: `p${pod}_`, count: 1000 }),
          }),
        ),
      );
      const stored = await admin.query(
        `SELECT count(*)::int AS n FROM "${SCHEMA}".usage_counter_daily WHERE day = $1`,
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
        pools.map((_, pod) =>
          podStore({ pod }).incrementErrors({ day: DAY, rows: rows({ pod }) }),
        ),
      );
      const stored = await admin.query(
        `SELECT count(*)::int AS n FROM "${SCHEMA}".usage_error_daily WHERE day = $1`,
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
