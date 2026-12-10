/**
 * Run retention against a REAL Postgres: which finished runs are deleted, that
 * live runs are never touched, that the newest artifact per context key keeps
 * its run (so earlier-run seeding and `consumes` keep working), and that
 * steps and artifacts cascade with the run. Also runs the 0017 data migration.
 *
 * Gated on CHECKSTACK_IT (shared compose Postgres), like the other
 * `*.it.test.ts` files here.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { purgeFinishedRuns } from "./retention";

const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ??
  "postgres://postgres:postgres@localhost:5432/postgres";
const SCHEMA = "automation_it_retention";

const NOW = new Date("2026-06-01T00:00:00Z");
const OLD = new Date("2026-01-01T00:00:00Z"); // 151 days before NOW
const RECENT = new Date("2026-05-20T00:00:00Z"); // 12 days before NOW

let admin: Pool;
let pool: Pool;
let db: SafeDatabase<typeof schema>;

async function insertRun({
  id,
  automationId = "auto-1",
  status,
  startedAt = OLD,
  finishedAt,
}: {
  id: string;
  automationId?: string;
  status: string;
  startedAt?: Date;
  finishedAt: Date | null;
}): Promise<void> {
  await pool.query(
    `INSERT INTO automation_runs
       (id, automation_id, trigger_id, trigger_event_id, trigger_payload, status, started_at, finished_at)
     VALUES ($1, $2, 't', 'test.event', '{}'::jsonb, $3, $4, $5)`,
    [id, automationId, status, startedAt, finishedAt],
  );
  await pool.query(
    `INSERT INTO automation_run_steps (id, run_id, action_path, action_kind)
     VALUES ($1, $2, 'actions[0]', 'provider')`,
    [`${id}-step`, id],
  );
}

async function insertArtifact({
  runId,
  automationId = "auto-1",
  actionId = "opener",
  artifactType = "test.recorded",
  contextKey,
  createdAt,
  closedAt = null,
}: {
  runId: string;
  automationId?: string;
  actionId?: string | null;
  artifactType?: string;
  contextKey: string | null;
  createdAt: Date;
  closedAt?: Date | null;
}): Promise<void> {
  await pool.query(
    `INSERT INTO automation_artifacts
       (id, automation_id, run_id, step_id, action_id, artifact_type, data, context_key, closed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb, $7, $8, $9)`,
    [
      `${runId}-${actionId ?? "none"}-${artifactType}`,
      automationId,
      runId,
      `${runId}-step`,
      actionId,
      artifactType,
      contextKey,
      closedAt,
      createdAt,
    ],
  );
}

async function remainingRuns(): Promise<string[]> {
  const res = await pool.query(`SELECT id FROM automation_runs ORDER BY id`);
  return res.rows.map((row: { id: string }) => row.id);
}

describe.skipIf(!process.env.CHECKSTACK_IT)("run retention (shared Postgres)", () => {
  beforeAll(async () => {
    admin = new Pool({ connectionString: PG_URL });
    await admin.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
    // The tables retention reads and the cascades it relies on.
    await admin.query(
      `CREATE TABLE "${SCHEMA}".automation_runs (
        id text PRIMARY KEY,
        automation_id text NOT NULL,
        trigger_id text NOT NULL,
        trigger_event_id text NOT NULL,
        trigger_payload jsonb NOT NULL,
        context_key text,
        subject jsonb,
        status text NOT NULL DEFAULT 'pending',
        error_message text,
        started_at timestamp NOT NULL DEFAULT now(),
        finished_at timestamp
      )`,
    );
    await admin.query(
      `CREATE TABLE "${SCHEMA}".automation_run_steps (
        id text PRIMARY KEY,
        run_id text NOT NULL REFERENCES "${SCHEMA}".automation_runs(id) ON DELETE CASCADE,
        action_path text NOT NULL,
        action_id text,
        action_kind text NOT NULL,
        provider_action_id text,
        status text NOT NULL DEFAULT 'pending',
        attempts integer NOT NULL DEFAULT 0,
        error_message text,
        result_payload jsonb,
        started_at timestamp NOT NULL DEFAULT now(),
        finished_at timestamp
      )`,
    );
    await admin.query(
      `CREATE TABLE "${SCHEMA}".automation_artifacts (
        id text PRIMARY KEY,
        automation_id text NOT NULL,
        run_id text NOT NULL REFERENCES "${SCHEMA}".automation_runs(id) ON DELETE CASCADE,
        step_id text NOT NULL REFERENCES "${SCHEMA}".automation_run_steps(id) ON DELETE CASCADE,
        action_id text,
        artifact_type text NOT NULL,
        data jsonb NOT NULL,
        context_key text,
        closed_at timestamp,
        created_at timestamp NOT NULL DEFAULT now()
      )`,
    );
    pool = new Pool({
      connectionString: PG_URL,
      options: `-c search_path=${SCHEMA}`,
    });
    db = drizzle(pool, { schema }) as unknown as SafeDatabase<typeof schema>;
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE automation_runs CASCADE`);
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
    await admin?.end();
  });

  it("deletes old finished runs and keeps recent and live ones", async () => {
    await insertRun({ id: "old-success", status: "success", finishedAt: OLD });
    await insertRun({ id: "old-failed", status: "failed", finishedAt: OLD });
    await insertRun({ id: "old-cancelled", status: "cancelled", finishedAt: OLD });
    // A finished run that never recorded finished_at falls back to started_at.
    await insertRun({ id: "old-skipped", status: "skipped", finishedAt: null });
    await insertRun({ id: "recent-success", status: "success", finishedAt: RECENT });
    await insertRun({ id: "old-waiting", status: "waiting", finishedAt: null });
    await insertRun({ id: "old-running", status: "running", finishedAt: null });
    await insertRun({ id: "old-pending", status: "pending", finishedAt: null });

    const deleted = await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    expect(deleted).toBe(4);
    expect(await remainingRuns()).toEqual([
      "old-pending",
      "old-running",
      "old-waiting",
      "recent-success",
    ]);
  });

  it("cascades steps and artifacts with the run", async () => {
    await insertRun({ id: "old", status: "success", finishedAt: OLD });
    await insertArtifact({ runId: "old", contextKey: null, createdAt: OLD });

    await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    const steps = await pool.query(`SELECT count(*)::int AS n FROM automation_run_steps`);
    const artifacts = await pool.query(`SELECT count(*)::int AS n FROM automation_artifacts`);
    expect(steps.rows[0].n).toBe(0);
    expect(artifacts.rows[0].n).toBe(0);
  });

  it("keeps the run holding the newest artifact per context key and action", async () => {
    // Two old runs for issue A: only the newer one's artifact is still read.
    await insertRun({ id: "a-first", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "a-first",
      contextKey: "issue:A",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertRun({ id: "a-second", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "a-second",
      contextKey: "issue:A",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });
    // Issue B's only artifact: kept however old.
    await insertRun({ id: "b-only", status: "success", finishedAt: OLD });
    await insertArtifact({ runId: "b-only", contextKey: "issue:B", createdAt: OLD });
    // No context key: never read across runs, so it holds nothing.
    await insertRun({ id: "no-key", status: "success", finishedAt: OLD });
    await insertArtifact({ runId: "no-key", contextKey: null, createdAt: OLD });
    // A closed artifact is not read either.
    await insertRun({ id: "closed", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "closed",
      contextKey: "issue:C",
      createdAt: OLD,
      closedAt: OLD,
    });

    await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    expect(await remainingRuns()).toEqual(["a-second", "b-only"]);
  });

  it("keeps the run holding the newest artifact of a type for `consumes`", async () => {
    // Different action ids, same type and context key: the per-action rule
    // keeps both, the per-type rule only matters without an action id.
    await insertRun({ id: "typed-old", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "typed-old",
      actionId: null,
      contextKey: "issue:A",
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    await insertRun({ id: "typed-new", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "typed-new",
      actionId: null,
      contextKey: "issue:A",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });

    await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    expect(await remainingRuns()).toEqual(["typed-new"]);
  });

  it("migration 0017 re-types only the clear_system artifacts", async () => {
    await insertRun({ id: "r", status: "success", finishedAt: RECENT });
    await pool.query(
      `INSERT INTO automation_artifacts (id, automation_id, run_id, step_id, action_id, artifact_type, data)
       VALUES
         ('cleared', 'auto-1', 'r', 'r-step', 'clear', 'maintenance.window', '{"systemId":"s","closedMaintenanceIds":[]}'::jsonb),
         ('window', 'auto-1', 'r', 'r-step', 'open', 'maintenance.window', '{"maintenanceId":"m"}'::jsonb)`,
    );
    const sql = readFileSync(
      join(import.meta.dir, "..", "drizzle", "0017_cleared_windows_artifact_type.sql"),
      "utf8",
    );
    await pool.query(sql);
    await pool.query(sql); // idempotent
    const res = await pool.query(
      `SELECT id, artifact_type FROM automation_artifacts ORDER BY id`,
    );
    expect(res.rows).toEqual([
      { id: "cleared", artifact_type: "maintenance.cleared_windows" },
      { id: "window", artifact_type: "maintenance.window" },
    ]);
  });

  it("deletes in batches until nothing expired is left", async () => {
    for (let i = 0; i < 7; i++) {
      await insertRun({ id: `old-${i}`, status: "success", finishedAt: OLD });
    }
    const deleted = await purgeFinishedRuns({
      db,
      retentionDays: 90,
      now: NOW,
      batchSize: 3,
    });
    expect(deleted).toBe(7);
    expect(await remainingRuns()).toEqual([]);
  });
});
