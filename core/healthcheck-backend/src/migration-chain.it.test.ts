/**
 * Integration test (real Postgres) of the healthcheck migration CHAIN through
 * the real migrator (`withTestDb` runs the runtime-prepared folder), after the
 * result-viewer merge put its `0026_abnormal_tag` (assertion model v2 + run
 * captures) right after the integration line's `0025_crazy_robbie_robertson`
 * (recovery time):
 *
 * - FRESH: the full chain applies to an empty schema and the final shape
 *   holds both sides' columns/tables.
 * - FROM THE PREVIOUS STATE: a database migrated only up to 0025 and
 *   POPULATED (legacy flat rule lists, an assignment with a recovery time,
 *   v1 thresholds, a run) then migrates to 0026: only 0026 runs, the rules
 *   become valid v2 sets, and 0025's data is untouched.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { AssertionSetSchema, validateAssertionSet } from "@checkstack/common";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

const JournalSchema = z.object({
  entries: z.array(z.object({ idx: z.number(), tag: z.string() }).passthrough()),
}).passthrough();

const journal = JournalSchema.parse(
  JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")),
);
const PREVIOUS_TAG = "0025_crazy_robbie_robertson";
const NEXT_TAG = "0026_abnormal_tag";

/** A copy of the migrations folder whose journal ends at `lastTag`. */
function folderUpTo(lastTag: string): string {
  const dir = mkdtempSync(join(tmpdir(), "hc-chain-"));
  cpSync(migrationsFolder, dir, { recursive: true });
  const cut = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (cut === -1) throw new Error(`no migration ${lastTag}`);
  writeFileSync(
    join(dir, "meta", "_journal.json"),
    JSON.stringify({ ...journal, entries: journal.entries.slice(0, cut + 1) }, null, 2),
  );
  return dir;
}

const CONFIG_ID = "00000000-0000-4000-8000-0000000000c1";
const RUN_ID = "00000000-0000-4000-8000-0000000000a1";

const legacyCollectors = [
  {
    id: "c1",
    collectorId: "healthcheck-http.request",
    config: {},
    assertions: [
      { field: "statusCode", operator: "lessThan", value: 400 },
      { field: "body.$", jsonPath: "$.items[*].state", operator: "equals", value: "up" },
      { field: "ok", operator: "isTrue" },
    ],
  },
];

describe.skipIf(!isIntegrationEnabled())("healthcheck migration chain (real Postgres)", () => {
  describe("fresh database", () => {
    let testDb: TestDb<typeof schema>;
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
    });
    afterAll(async () => {
      await testDb?.dispose();
    });

    it("applies every migration, 0026 right after 0025", async () => {
      const { rows } = await testDb.pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM "${testDb.schema}"."__drizzle_migrations"`,
      );
      expect(Number(rows[0]?.n)).toBe(journal.entries.length);
      const previousIndex = journal.entries.findIndex((entry) => entry.tag === PREVIOUS_TAG);
      expect(journal.entries[previousIndex + 1]?.tag).toBe(NEXT_TAG);
    });

    it("holds both sides' schema: recovery_seconds and the run-capture table", async () => {
      const { rows } = await testDb.pool.query<{ table_name: string; column_name: string }>(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = $1 AND (
            (table_name = 'system_health_checks' AND column_name = 'recovery_seconds') OR
            (table_name = 'health_check_run_captures' AND column_name = 'captures'))`,
        [testDb.schema],
      );
      expect(rows.map((row) => `${row.table_name}.${row.column_name}`).toSorted()).toEqual([
        "health_check_run_captures.captures",
        "system_health_checks.recovery_seconds",
      ]);
    });
  });

  describe("from the previous state (migrated to 0025, populated)", () => {
    let previous: TestDb<typeof schema>;
    let current: TestDb<typeof schema>;
    let partialFolder: string;
    const schemaName = `it_hc_chain_${crypto.randomUUID().replaceAll("-", "")}`;

    beforeAll(async () => {
      partialFolder = folderUpTo(PREVIOUS_TAG);
      previous = await withTestDb({ schema, migrationsFolder: partialFolder, schemaName });
      await previous.pool.query(
        `INSERT INTO health_check_configurations (id, name, strategy_id, config, collectors, interval_seconds)
         VALUES ($1, 'API', 'healthcheck-http.http', '{}'::jsonb, $2::jsonb, 60)`,
        [CONFIG_ID, JSON.stringify(legacyCollectors)],
      );
      await previous.pool.query(
        `INSERT INTO system_health_checks (system_id, configuration_id, state_thresholds, recovery_seconds)
         VALUES ('sys-1', $1, $2::jsonb, 900)`,
        [
          CONFIG_ID,
          JSON.stringify({
            version: 2,
            data: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 5 } },
          }),
        ],
      );
      await previous.pool.query(
        `INSERT INTO health_check_runs (id, configuration_id, system_id, status) VALUES ($1, $2, 'sys-1', 'healthy')`,
        [RUN_ID, CONFIG_ID],
      );
      // Migrate the SAME schema with the full folder: only 0026 is pending.
      current = await withTestDb({ schema, migrationsFolder, schemaName });
    });

    afterAll(async () => {
      await current?.dispose();
      await previous?.pool.end();
      if (partialFolder) rmSync(partialFolder, { recursive: true, force: true });
    });

    it("applies only the pending migration", async () => {
      const { rows } = await current.pool.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM "${schemaName}"."__drizzle_migrations"`,
      );
      expect(Number(rows[0]?.n)).toBe(journal.entries.length);
    });

    it("turns the populated legacy rules into valid v2 sets", async () => {
      const { rows } = await current.pool.query<{ collectors: Array<{ assertions: unknown }> }>(
        `SELECT collectors FROM health_check_configurations WHERE id = $1`,
        [CONFIG_ID],
      );
      const set = AssertionSetSchema.parse(rows[0]?.collectors[0]?.assertions);
      expect(set).toHaveLength(3);
      expect(validateAssertionSet({ set })).toEqual([]);
      expect(set.map((item) => ("field" in item ? item.field : undefined))).toEqual([
        "statusCode",
        "body",
        "ok",
      ]);
    });

    it("keeps 0025's data (recovery time, thresholds) and the runs", async () => {
      const { rows } = await current.pool.query<{ recovery_seconds: number; version: number }>(
        `SELECT recovery_seconds, (state_thresholds->>'version')::int AS version
           FROM system_health_checks WHERE configuration_id = $1`,
        [CONFIG_ID],
      );
      // 0032 stores the thresholds in the form the previous release reads.
      expect(rows[0]).toEqual({ recovery_seconds: 900, version: 1 });
      const runs = await current.pool.query(`SELECT id FROM health_check_runs WHERE id = $1`, [RUN_ID]);
      expect(runs.rowCount).toBe(1);
    });

    it("the new run-capture table accepts a capture for the existing run", async () => {
      await current.pool.query(
        `INSERT INTO health_check_run_captures (run_id, configuration_id, system_id, healthy, captures)
         VALUES ($1, $2, 'sys-1', true, '{}'::jsonb)`,
        [RUN_ID, CONFIG_ID],
      );
      const { rowCount } = await current.pool.query(
        `SELECT 1 FROM health_check_run_captures WHERE run_id = $1`,
        [RUN_ID],
      );
      expect(rowCount).toBe(1);
    });
  });
});
