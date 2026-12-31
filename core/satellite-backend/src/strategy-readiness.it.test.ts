/**
 * Integration test (real Postgres): a satellite's reported strategy readiness
 * is durable and read the same on every pod.
 *
 * The unit suite runs in one process and cannot prove the
 * `.claude/rules/state-and-scale.md` property for this feature: the assignment
 * guard runs on whichever pod handles the API call, while the satellite's
 * heartbeat landed on another. Two `SatelliteService` instances over separate
 * pools to ONE database model that; the report written through pod A must be
 * visible through pod B.
 *
 * Gated behind `CHECKSTACK_IT=1`; connection from `CHECKSTACK_IT_PG_URL`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import type { Pool } from "pg";

import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";

import * as schema from "./schema";
import { SatelliteService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const BROWSER = "healthcheck-browser.browser";

describe.skipIf(!isIntegrationEnabled())(
  "satellite strategy readiness across pods (real Postgres)",
  () => {
    let testDb: TestDb<typeof schema>;
    let podA: { pool: Pool; service: SatelliteService };
    let podB: { pool: Pool; service: SatelliteService };

    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      const a = testDb.openPool();
      const b = testDb.openPool();
      podA = { pool: a.pool, service: new SatelliteService(a.db) };
      podB = { pool: b.pool, service: new SatelliteService(b.db) };
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    async function insertSatellite({ name }: { name: string }): Promise<string> {
      const { rows } = await podA.pool.query<{ id: string }>(
        `INSERT INTO satellites (name, region, token_hash)
         VALUES ($1, 'eu', 'hash') RETURNING id`,
        [name],
      );
      return rows[0]!.id;
    }

    it("defaults to an empty report (unknown, not ready) for an existing satellite", async () => {
      const id = await insertSatellite({ name: "never-reported" });
      const [row] = await podB.service.getStrategyReadiness([id]);
      expect(row?.strategyReadiness).toEqual({});
    });

    it("a report written through pod A is read through pod B", async () => {
      const id = await insertSatellite({ name: "no-browser" });
      await podA.service.updateStrategyReadiness(id, {
        [BROWSER]: { ready: false, reason: "Browser unavailable: no browser" },
      });
      const [row] = await podB.service.getStrategyReadiness([id]);
      expect(row?.name).toBe("no-browser");
      expect(row?.strategyReadiness[BROWSER]).toEqual({
        ready: false,
        reason: "Browser unavailable: no browser",
      });
    });

    it("converges when the satellite becomes ready, and an unchanged report writes nothing", async () => {
      const id = await insertSatellite({ name: "gets-a-browser" });
      await podA.service.updateStrategyReadiness(id, {
        [BROWSER]: { ready: false, reason: "no browser" },
      });
      await podA.service.updateStrategyReadiness(id, {
        [BROWSER]: { ready: true },
      });
      expect(
        (await podB.service.getStrategyReadiness([id]))[0]?.strategyReadiness,
      ).toEqual({ [BROWSER]: { ready: true } });

      // The same report again must not rewrite the row (xmin stays put).
      const before = await podA.pool.query<{ xmin: string }>(
        `SELECT xmin::text FROM satellites WHERE id = $1`,
        [id],
      );
      await podB.service.updateStrategyReadiness(id, {
        [BROWSER]: { ready: true },
      });
      const after = await podA.pool.query<{ xmin: string }>(
        `SELECT xmin::text FROM satellites WHERE id = $1`,
        [id],
      );
      expect(after.rows[0]?.xmin).toBe(before.rows[0]?.xmin);
    });

    it("ignores ids that are not uuids and unknown satellites", async () => {
      expect(await podA.service.getStrategyReadiness(["not-a-uuid"])).toEqual([]);
      expect(
        await podA.service.getStrategyReadiness([
          "00000000-0000-4000-8000-000000000000",
        ]),
      ).toEqual([]);
    });
  },
);
