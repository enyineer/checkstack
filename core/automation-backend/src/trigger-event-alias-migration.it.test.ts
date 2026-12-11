/**
 * Migration 0019 against a REAL Postgres on populated data: stored automation
 * definitions, waiting runs' wait configs and in-flight scope snapshots that
 * still reference the removed `trigger.eventId` scope alias are rewritten to
 * the canonical `trigger.event`, and nothing else is touched.
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files here.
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

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const migrationSql = readFileSync(
  join(migrationsFolder, "0019_rewrite_trigger_event_id_alias.sql"),
  "utf8",
);

/** Run every statement of the migration (as the migrator does). */
async function runMigration(pool: Pool): Promise<void> {
  for (const statement of migrationSql.split("--> statement-breakpoint")) {
    await pool.query(statement);
  }
}

let testDb: TestDb<typeof schema>;
let pool: Pool;

describe.skipIf(!isIntegrationEnabled())(
  "migration 0019: rewrite the trigger.eventId alias",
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

    async function insertAutomation({
      id,
      definition,
    }: {
      id: string;
      definition: Record<string, unknown>;
    }): Promise<void> {
      await pool.query(
        `INSERT INTO automations (id, name, definition) VALUES ($1, $1, $2::jsonb)`,
        [id, JSON.stringify(definition)],
      );
    }

    async function definitionOf(id: string): Promise<unknown> {
      const res = await pool.query(
        `SELECT definition FROM automations WHERE id = $1`,
        [id],
      );
      return res.rows[0]?.definition;
    }

    async function insertRun(id: string): Promise<void> {
      await pool.query(
        `INSERT INTO automation_runs
           (id, automation_id, trigger_id, trigger_event_id, trigger_payload, status)
         VALUES ($1, 'legacy', 't', 'incident.created', '{}'::jsonb, 'waiting')`,
        [id],
      );
    }

    it("rewrites templates, conditions and scripts in stored definitions", async () => {
      const legacy = {
        triggers: [{ event: "incident.created" }],
        conditions: [{ template: "{{ trigger.eventId == 'incident.created' }}" }],
        actions: [
          {
            action: "notification.send",
            config: {
              title: "Event {{ trigger.eventId }} / {{trigger.eventId|upper}}",
              script:
                "const a = context.trigger.eventId; const b = trigger['eventId']; const c = trigger[\"eventId\"];",
            },
          },
        ],
      };
      await insertAutomation({ id: "legacy", definition: legacy });
      // Look-alikes that are NOT the alias must survive untouched.
      const lookAlikes = {
        triggers: [{ event: "incident.created" }],
        actions: [
          {
            action: "x.y",
            config: {
              a: "{{ trigger.eventIdSuffix }}",
              b: "{{ mytrigger.eventId }}",
              c: "{{ trigger.payload.eventId }}",
            },
          },
        ],
      };
      await insertAutomation({ id: "lookalike", definition: lookAlikes });

      await runMigration(pool);
      await runMigration(pool); // idempotent

      expect(await definitionOf("legacy")).toEqual({
        triggers: [{ event: "incident.created" }],
        conditions: [{ template: "{{ trigger.event == 'incident.created' }}" }],
        actions: [
          {
            action: "notification.send",
            config: {
              title: "Event {{ trigger.event }} / {{trigger.event|upper}}",
              script:
                "const a = context.trigger.event; const b = trigger['event']; const c = trigger[\"event\"];",
            },
          },
        ],
      });
      expect(await definitionOf("lookalike")).toEqual(lookAlikes);
    });

    it("rewrites waiting runs' wait configs and drops the alias from scope snapshots", async () => {
      await insertAutomation({
        id: "legacy",
        definition: { triggers: [{ event: "incident.created" }] },
      });
      await insertRun("run-alias");
      await insertRun("run-only-alias");
      await insertRun("run-clean");
      await pool.query(
        `INSERT INTO automation_wait_locks (id, run_id, action_path, event_id, wait_config)
         VALUES ('lock-1', 'run-alias', 'actions[0]', 'incident.resolved',
                 '{"condition":"{{ trigger.eventId == ''incident.resolved'' }}"}'::jsonb)`,
      );
      await pool.query(
        `INSERT INTO automation_run_state (run_id, scope_snapshot) VALUES
           ('run-alias', '{"trigger":{"id":"t","event":"incident.created","eventId":"incident.created","payload":{}},"variables":{}}'::jsonb),
           ('run-only-alias', '{"trigger":{"id":"t","eventId":"incident.updated","payload":{}},"variables":{}}'::jsonb),
           ('run-clean', '{"trigger":{"id":"t","event":"incident.created","payload":{"eventId":"keep"}},"variables":{}}'::jsonb)`,
      );

      await runMigration(pool);
      await runMigration(pool); // idempotent

      const lock = await pool.query(
        `SELECT wait_config FROM automation_wait_locks WHERE id = 'lock-1'`,
      );
      expect(lock.rows[0].wait_config).toEqual({
        condition: "{{ trigger.event == 'incident.resolved' }}",
      });

      const state = await pool.query(
        `SELECT run_id, scope_snapshot FROM automation_run_state ORDER BY run_id`,
      );
      expect(state.rows).toEqual([
        {
          run_id: "run-alias",
          scope_snapshot: {
            trigger: { id: "t", event: "incident.created", payload: {} },
            variables: {},
          },
        },
        {
          run_id: "run-clean",
          scope_snapshot: {
            trigger: { id: "t", event: "incident.created", payload: { eventId: "keep" } },
            variables: {},
          },
        },
        {
          run_id: "run-only-alias",
          scope_snapshot: {
            trigger: { id: "t", event: "incident.updated", payload: {} },
            variables: {},
          },
        },
      ]);
    });
  },
);
