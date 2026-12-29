/**
 * Real-Postgres guard for the status-run visibility clauses of `getHistory` /
 * `getRunStats` (status-run-scope.ts): rows matching ANY clause are returned,
 * the filter runs BEFORE LIMIT / OFFSET so `total` counts only visible rows,
 * and an empty clause list returns nothing. Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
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

// The newest runs are counted one by one; older ones from their summaries
// (run-stats-query.it.test.ts).
const START = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 12 * 3_600_000);
const END = new Date();
/** `hours` after the window's start. */
const at = (hours: number) => new Date(START.getTime() + hours * 3_600_000).toISOString();

const C1 = crypto.randomUUID();
const C2 = crypto.randomUUID();
const C3 = crypto.randomUUID();

let testDb: TestDb<typeof schema>;
let service: HealthCheckService;

describe.skipIf(!isIntegrationEnabled())(
  "status run visibility clauses (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      service = new HealthCheckService(
        testDb.db,
        {} as unknown as HealthCheckRegistry,
        {} as unknown as CollectorRegistry,
      );
      for (const id of [C1, C2, C3]) {
        await testDb.pool.query(
          `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
           VALUES ($1, 'it', 'it', '{}', 60)`,
          [id],
        );
      }
      const rows: Array<[string, string, string]> = [
        ["s1", C1, at(1)],
        ["s1", C2, at(2)],
        ["s2", C1, at(3)],
        ["s2", C2, at(4)],
        ["s3", C3, at(5)],
        ["s3", C3, at(6)],
      ];
      for (const [systemId, configurationId, at] of rows) {
        await testDb.pool.query(
          `INSERT INTO health_check_runs (id, configuration_id, system_id, status, latency_ms, timestamp)
           VALUES ($1, $2, $3, 'healthy', 10, $4)`,
          [crypto.randomUUID(), configurationId, systemId, at],
        );
      }
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    // A team-grant holder on system s1 (checks C1 only visible) OR on check C3.
    const scope = [
      { systemIds: ["s1"], configurationIds: [C1] },
      { configurationIds: [C3] },
    ];

    it("returns rows matching any clause, filtered before LIMIT/OFFSET", async () => {
      const page1 = await service.getHistory({ sortOrder: "asc", limit: 2, offset: 0, scope });
      expect(page1.total).toBe(3);
      expect(page1.runs.map((r) => [r.systemId, r.configurationId])).toEqual([
        ["s1", C1],
        ["s3", C3],
      ]);
      const page2 = await service.getHistory({ sortOrder: "asc", limit: 2, offset: 2, scope });
      expect(page2.total).toBe(3);
      expect(page2.runs).toHaveLength(1);
    });

    it("run stats count only visible rows", async () => {
      const stats = await service.getRunStats({ startDate: START, endDate: END, scope });
      expect(stats.total.runCount).toBe(3);
    });

    it("no clause: nothing; no scope: everything", async () => {
      expect((await service.getHistory({ sortOrder: "asc", scope: [] })).total).toBe(0);
      expect((await service.getRunStats({ startDate: START, endDate: END, scope: [] })).total.runCount).toBe(0);
      expect((await service.getHistory({ sortOrder: "asc" })).total).toBe(6);
    });
  },
);
