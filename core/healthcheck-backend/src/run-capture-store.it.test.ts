/**
 * Integration test for the run-capture retention against a REAL Postgres:
 * a healthy capture replaces the previous healthy capture of the same slice
 * (check x system x environment x location), failing captures are kept, other
 * slices are untouched, and deleting a run (retention) cascades to its
 * capture. The NULL-aware slice match and the ON DELETE CASCADE are exactly
 * what a mocked db cannot prove.
 *
 * Gated on CHECKSTACK_IT like the other *.it.test.ts here.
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
import type { HealthCheckStatus, RunCaptures } from "@checkstack/healthcheck-common";
import * as schema from "./schema";
import { readRunCaptures, storeRunCaptures } from "./run-capture-store";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const CONFIG_ID = crypto.randomUUID();
const CAPTURES: RunCaptures = {
  "entry-1": {
    sections: [{ kind: "body", field: "body", text: "ok", byteLength: 2 }],
  },
};

let testDb: TestDb<typeof schema>;
let pool: Pool;

async function insertRun({
  status,
  environmentId = null,
  systemId = "sys-a",
  sourceId = null,
}: {
  status: HealthCheckStatus;
  environmentId?: string | null;
  systemId?: string;
  sourceId?: string | null;
}): Promise<string> {
  const runId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO health_check_runs (id, configuration_id, system_id, environment_id, status, source_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [runId, CONFIG_ID, systemId, environmentId, status, sourceId],
  );
  await storeRunCaptures({
    db: testDb.db,
    runId,
    configurationId: CONFIG_ID,
    systemId,
    environmentId,
    sourceId,
    status,
    captures: CAPTURES,
  });
  return runId;
}

async function captureRunIds(): Promise<string[]> {
  const { rows } = await pool.query<{ run_id: string }>(
    `SELECT run_id FROM health_check_run_captures ORDER BY created_at, run_id`,
  );
  return rows.map((row) => row.run_id);
}

describe.skipIf(!isIntegrationEnabled())(
  "run capture retention (shared Postgres)",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
      await pool.query(
        `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
         VALUES ($1, 'it', 'it', '{}', 60)`,
        [CONFIG_ID],
      );
    });

    afterAll(async () => {
      await testDb?.dispose();
    });

    beforeEach(async () => {
      await pool.query(`TRUNCATE health_check_runs CASCADE`);
    });

    it("a second healthy run replaces the first healthy capture but keeps failing ones", async () => {
      const failing = await insertRun({ status: "unhealthy" });
      const degraded = await insertRun({ status: "degraded" });
      const firstHealthy = await insertRun({ status: "healthy" });
      const secondHealthy = await insertRun({ status: "healthy" });

      const kept = await captureRunIds();
      expect(kept).toContain(failing);
      expect(kept).toContain(degraded);
      expect(kept).toContain(secondHealthy);
      expect(kept).not.toContain(firstHealthy);
      expect(await readRunCaptures({ db: testDb.db, runId: secondHealthy })).toEqual(
        CAPTURES,
      );
      expect(await readRunCaptures({ db: testDb.db, runId: firstHealthy })).toBeUndefined();
    });

    it("keeps one healthy capture per slice, NULL environment and location included", async () => {
      const envless = await insertRun({ status: "healthy" });
      const prod = await insertRun({ status: "healthy", environmentId: "prod" });
      const satellite = await insertRun({ status: "healthy", sourceId: "sat-1" });
      const otherSystem = await insertRun({ status: "healthy", systemId: "sys-b" });

      const replacedEnvless = await insertRun({ status: "healthy" });

      const kept = await captureRunIds();
      expect(kept).not.toContain(envless);
      expect(kept).toContain(replacedEnvless);
      expect(kept).toContain(prod);
      expect(kept).toContain(satellite);
      expect(kept).toContain(otherSystem);
    });

    it("deleting a run (retention) deletes its capture", async () => {
      const failing = await insertRun({ status: "unhealthy" });
      await pool.query(`DELETE FROM health_check_runs WHERE id = $1`, [failing]);
      expect(await captureRunIds()).toEqual([]);
    });
  },
);
