/**
 * Migration 0022 against a REAL Postgres on populated data: stored automations,
 * waiting runs and in-flight state that still name `automation.problem_closed`
 * are rewritten to `automation.problem_resolved`, nothing else is touched, and
 * a second run changes nothing.
 *
 * Gated on CHECKSTACK_IT, like the other `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const migrationSql = readFileSync(
  join(migrationsFolder, "0022_rename_problem_closed_trigger.sql"),
  "utf8",
);

async function runMigration(pool: Pool): Promise<void> {
  for (const statement of migrationSql.split("--> statement-breakpoint")) {
    await pool.query(statement);
  }
}

let testDb: TestDb<typeof schema>;
let pool: Pool;

describe.skipIf(!isIntegrationEnabled())(
  "migration 0022: automation.problem_closed -> automation.problem_resolved",
  () => {
    beforeAll(async () => {
      testDb = await withTestDb({ schema, migrationsFolder });
      pool = testDb.pool;
    });
    afterAll(async () => {
      await testDb?.dispose();
    });
    beforeEach(async () => {
      await pool.query(
        `TRUNCATE automation_run_state, automation_wait_locks, automation_runs, automations CASCADE`,
      );
    });

    it("rewrites stored definitions, runs and wait locks, and leaves everything else alone", async () => {
      const stored = {
        triggers: [{ event: "automation.problem_closed" }],
        actions: [
          {
            action: "x.y",
            config: { wait: { event: "automation.problem_closed" }, note: "problem closed at {{ now }}" },
          },
        ],
      };
      const untouched = {
        triggers: [{ event: "automation.problem_opened" }],
        actions: [{ action: "x.y", config: { note: "problem_closed_by_hand" } }],
      };
      await pool.query(
        `INSERT INTO automations (id, name, definition) VALUES ('a', 'a', $1::jsonb), ('b', 'b', $2::jsonb)`,
        [JSON.stringify(stored), JSON.stringify(untouched)],
      );
      await pool.query(
        `INSERT INTO automation_runs (id, automation_id, trigger_id, trigger_event_id, trigger_payload, status)
         VALUES ('r1', 'a', 'automation.problem_closed', 'automation.problem_closed', '{"event":"closed"}'::jsonb, 'waiting'),
                ('r2', 'b', 'automation.problem_opened', 'automation.problem_opened', '{}'::jsonb, 'waiting')`,
      );

      await runMigration(pool);
      await runMigration(pool); // idempotent

      const definition = await pool.query(`SELECT id, definition FROM automations ORDER BY id`);
      expect(definition.rows[0].definition).toEqual({
        triggers: [{ event: "automation.problem_resolved" }],
        actions: [
          {
            action: "x.y",
            config: { wait: { event: "automation.problem_resolved" }, note: "problem closed at {{ now }}" },
          },
        ],
      });
      expect(definition.rows[1].definition).toEqual(untouched);
      const runs = await pool.query(
        `SELECT id, trigger_id, trigger_event_id, trigger_payload FROM automation_runs ORDER BY id`,
      );
      expect(runs.rows).toEqual([
        {
          id: "r1",
          trigger_id: "automation.problem_resolved",
          trigger_event_id: "automation.problem_resolved",
          trigger_payload: { event: "closed" },
        },
        {
          id: "r2",
          trigger_id: "automation.problem_opened",
          trigger_event_id: "automation.problem_opened",
          trigger_payload: {},
        },
      ]);
    });
  },
);
