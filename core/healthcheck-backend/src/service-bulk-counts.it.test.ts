/**
 * Integration test for `HealthCheckService.getBulkAssignedHealthCheckCounts`
 * against a REAL Postgres. The method's whole point is the GROUP BY / COUNT and
 * the zero-fill for systems with no rows - behaviour a mocked db cannot prove
 * (the database does the grouping). These tests pin: counts are grouped per
 * system, systems with no assignments report 0, requested-but-absent systems
 * report 0, and non-requested systems never leak in.
 *
 * Gated on CHECKSTACK_IT so it runs in CI (shared compose Postgres) and is
 * skipped in the default `bun test` run, matching the other *.it.test.ts here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { Pool } from "pg";
import type {
  HealthCheckRegistry,
  CollectorRegistry,
} from "@checkstack/healthcheck-backend-api";
import * as schema from "./schema";
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

let testDb: TestDb<typeof schema>;
let pool: Pool;
let service: HealthCheckService;

/**
 * Seed the parent `health_check_configurations` row the real schema's foreign
 * key requires (the migrations, not hand DDL, build the tables).
 */
async function insertConfiguration({ id }: { id: string }): Promise<void> {
  await pool.query(
    `INSERT INTO health_check_configurations
       (id, name, strategy_id, config, interval_seconds)
     VALUES ($1, 'it', 'it', '{}', 60)
     ON CONFLICT (id) DO NOTHING`,
    [id],
  );
}

async function insertAssignment(row: {
  systemId: string;
  configurationId: string;
}): Promise<void> {
  await insertConfiguration({ id: row.configurationId });
  await pool.query(
    `INSERT INTO system_health_checks (system_id, configuration_id)
     VALUES ($1, $2)`,
    [row.systemId, row.configurationId],
  );
}

describe.skipIf(!isIntegrationEnabled())(
  "HealthCheckService.getBulkAssignedHealthCheckCounts (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      const db = testDb.db;
      // registry / collectorRegistry are unused by the count method under test;
      // stub them so the constructor is satisfied without wiring real registries.
      const service_ = new HealthCheckService(
        db,
        {} as unknown as HealthCheckRegistry,
        {} as unknown as CollectorRegistry,
      );
      service = service_;
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`TRUNCATE system_health_checks`);
    });

    it("groups counts per system and zero-fills systems with no assignments", async () => {
      // sys-a: 2 assignments, sys-b: 1, sys-c: none.
      await insertAssignment({
        systemId: "sys-a",
        configurationId: crypto.randomUUID(),
      });
      await insertAssignment({
        systemId: "sys-a",
        configurationId: crypto.randomUUID(),
      });
      await insertAssignment({
        systemId: "sys-b",
        configurationId: crypto.randomUUID(),
      });

      const counts = await service.getBulkAssignedHealthCheckCounts([
        "sys-a",
        "sys-b",
        "sys-c",
      ]);

      expect(counts).toEqual({ "sys-a": 2, "sys-b": 1, "sys-c": 0 });
    });

    it("returns 0 for a requested system that has no rows at all", async () => {
      await insertAssignment({
        systemId: "sys-a",
        configurationId: crypto.randomUUID(),
      });

      const counts = await service.getBulkAssignedHealthCheckCounts([
        "sys-a",
        "missing",
      ]);

      expect(counts).toEqual({ "sys-a": 1, missing: 0 });
    });

    it("never leaks counts for systems not in the requested set", async () => {
      await insertAssignment({
        systemId: "sys-a",
        configurationId: crypto.randomUUID(),
      });
      await insertAssignment({
        systemId: "sys-other",
        configurationId: crypto.randomUUID(),
      });

      const counts = await service.getBulkAssignedHealthCheckCounts(["sys-a"]);

      expect(counts).toEqual({ "sys-a": 1 });
      expect(Object.keys(counts)).not.toContain("sys-other");
    });

    it("returns an empty map for an empty request without querying", async () => {
      expect(await service.getBulkAssignedHealthCheckCounts([])).toEqual({});
    });
  },
);
