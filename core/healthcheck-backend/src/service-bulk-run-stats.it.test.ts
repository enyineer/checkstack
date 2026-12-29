/**
 * Integration test for `HealthCheckService.getBulkRunStats` against a REAL
 * Postgres. The method's whole point is the single grouped read over
 * `health_check_runs` for MANY systems, then per-system summarization - so each
 * entry MUST be byte-identical to what the single `getRunStats({ systemId })`
 * would return for the same window. A mocked db cannot prove the `inArray`
 * grouping / windowing, so this real-DB guard pins the equivalence, the
 * per-system isolation, and the "systems with no runs are omitted" behavior
 * the status-page uptime column relies on.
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

// The newest runs are counted one by one; older ones from their summaries
// (run-stats-query.it.test.ts).
const START = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 12 * 3_600_000);
const END = new Date();
/** `hours` after the window's start. */
const at = (hours: number) => new Date(START.getTime() + hours * 3_600_000).toISOString();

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

async function insertRun(row: {
  systemId: string;
  status: string;
  latencyMs?: number | null;
  at: string;
  environmentId?: string | null;
}): Promise<void> {
  const configurationId = crypto.randomUUID();
  await insertConfiguration({ id: configurationId });
  await pool.query(
    `INSERT INTO health_check_runs
       (id, configuration_id, system_id, environment_id, status, latency_ms, timestamp)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      crypto.randomUUID(),
      configurationId,
      row.systemId,
      row.environmentId ?? null,
      row.status,
      row.latencyMs ?? null,
      row.at,
    ],
  );
}

describe.skipIf(!isIntegrationEnabled())(
  "HealthCheckService.getBulkRunStats (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      const db = testDb.db;
      // registry / collectorRegistry are unused by the stats read under test;
      // stub them so the constructor is satisfied.
      service = new HealthCheckService(
        db,
        {} as unknown as HealthCheckRegistry,
        {} as unknown as CollectorRegistry,
      );
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`TRUNCATE health_check_runs CASCADE`);
    });

    it("lists the environments each asked system has runs for, in one read", async () => {
      for (const [systemId, environmentId] of [
        ["sys-a", "prod"], ["sys-a", "prod"], ["sys-a", "dev"], ["sys-a", null],
        ["sys-b", null], ["sys-other", "prod"],
      ] as const) {
        await insertRun({ systemId, environmentId, status: "healthy", at: at(1) });
      }
      const found = await service.getEnvironmentIdsBySystem(["sys-a", "sys-b", "sys-none"]);
      expect([...found.keys()]).toEqual(["sys-a"]);
      expect(found.get("sys-a")?.toSorted()).toEqual(["dev", "prod"]);
      expect((await service.getEnvironmentIdsBySystem([])).size).toBe(0);
    });

    it("returns per-system stats identical to getRunStats for the same window", async () => {
      // sys-a: 3 healthy + 1 unhealthy; sys-b: 2 healthy; sys-c: no runs.
      await insertRun({ systemId: "sys-a", status: "healthy", latencyMs: 10, at: at(1) });
      await insertRun({ systemId: "sys-a", status: "healthy", latencyMs: 20, at: at(2) });
      await insertRun({ systemId: "sys-a", status: "healthy", latencyMs: 30, at: at(3) });
      await insertRun({ systemId: "sys-a", status: "unhealthy", latencyMs: 40, at: at(4) });
      await insertRun({ systemId: "sys-b", status: "healthy", latencyMs: 5, at: at(5) });
      await insertRun({ systemId: "sys-b", status: "healthy", latencyMs: 7, at: at(6) });
      // A run OUTSIDE the window must be ignored by both endpoints.
      await insertRun({ systemId: "sys-a", status: "unhealthy", at: at(-700) });

      const ids = ["sys-a", "sys-b", "sys-c"];
      const stats = await service.getBulkRunStats({
        systemIds: ids,
        startDate: START,
        endDate: END,
        maxBuckets: 24,
      });

      for (const systemId of ids) {
        const single = await service.getRunStats({ systemId, startDate: START, endDate: END, maxBuckets: 24 });
        if (single.total.runCount === 0) {
          // Zero-run systems are omitted from the bulk record.
          expect(stats[systemId]).toBeUndefined();
        } else {
          expect(stats[systemId]).toEqual(single);
        }
      }

      // sys-c had no runs => omitted; only populated systems are keys.
      expect(Object.keys(stats).toSorted()).toEqual(["sys-a", "sys-b"]);
      // Sanity: sys-a uptime = 3/4 healthy = 75%.
      expect(stats["sys-a"]?.total.uptimePct).toBe(75);
    });

    it("scopes uptime to the selected environments (status-page env filter)", async () => {
      // sys-a: prod 2 healthy; staging 1 healthy + 1 unhealthy; env-less 1
      // unhealthy. A prod-only page must count ONLY the two prod runs (100%),
      // never the staging or env-less runs.
      await insertRun({ systemId: "sys-a", status: "healthy", environmentId: "env-prod", at: at(1) });
      await insertRun({ systemId: "sys-a", status: "healthy", environmentId: "env-prod", at: at(2) });
      await insertRun({ systemId: "sys-a", status: "healthy", environmentId: "env-stage", at: at(3) });
      await insertRun({ systemId: "sys-a", status: "unhealthy", environmentId: "env-stage", at: at(4) });
      await insertRun({ systemId: "sys-a", status: "unhealthy", environmentId: null, at: at(5) });

      const prodOnly = await service.getBulkRunStats({
        systemIds: ["sys-a"],
        startDate: START,
        endDate: END,
        environmentIds: ["env-prod"],
        maxBuckets: 24,
      });
      expect(prodOnly["sys-a"]?.total.runCount).toBe(2);
      expect(prodOnly["sys-a"]?.total.uptimePct).toBe(100);

      // No env filter counts every run (5 total, 3 healthy = 60%).
      const all = await service.getBulkRunStats({
        systemIds: ["sys-a"],
        startDate: START,
        endDate: END,
        maxBuckets: 24,
      });
      expect(all["sys-a"]?.total.runCount).toBe(5);
      expect(all["sys-a"]?.total.uptimePct).toBe(60);

      // getRunStats honors the same set filter for the single-system uptime widget.
      const single = await service.getRunStats({
        systemId: "sys-a",
        startDate: START,
        endDate: END,
        environmentIds: ["env-prod", "env-stage"],
        maxBuckets: 24,
      });
      expect(single.total.runCount).toBe(4);
    });

    it("returns an empty record for an empty request without querying", async () => {
      expect(
        await service.getBulkRunStats({
          systemIds: [],
          startDate: START,
          endDate: END,
          maxBuckets: 1,
        }),
      ).toEqual({});
    });
  },
);
