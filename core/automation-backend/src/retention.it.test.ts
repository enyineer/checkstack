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
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { readFileSync } from "node:fs";
import type { Pool } from "pg";
import type { SafeDatabase } from "@checkstack/backend-api";
import * as schema from "./schema";
import { purgeFinishedRuns } from "./retention";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "drizzle",
);

const NOW = new Date("2026-06-01T00:00:00Z");
const OLD = new Date("2026-01-01T00:00:00Z"); // 151 days before NOW
const RECENT = new Date("2026-05-20T00:00:00Z"); // 12 days before NOW

let testDb: TestDb<typeof schema>;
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
  key = null,
  lifecycleEntity = null,
  createdAt,
  closedAt = null,
}: {
  runId: string;
  automationId?: string;
  actionId?: string | null;
  artifactType?: string;
  contextKey: string | null;
  key?: string | null;
  lifecycleEntity?: string | null;
  createdAt: Date;
  closedAt?: Date | null;
}): Promise<void> {
  await pool.query(
    `INSERT INTO automation_artifacts
       (id, automation_id, run_id, step_id, action_id, artifact_type, data, context_key, key, lifecycle_entity, closed_at, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb, $7, $8, $9, $10, $11)`,
    [
      `${runId}-${actionId ?? "none"}-${artifactType}`,
      automationId,
      runId,
      `${runId}-step`,
      actionId,
      artifactType,
      contextKey,
      key,
      lifecycleEntity,
      closedAt,
      createdAt,
    ],
  );
}

async function remainingRuns(): Promise<string[]> {
  const res = await pool.query(`SELECT id FROM automation_runs ORDER BY id`);
  return res.rows.map((row: { id: string }) => row.id);
}

describe.skipIf(!isIntegrationEnabled())("run retention (shared Postgres)", () => {
  beforeAll(async () => {
    // The real migrations build the tables retention reads and the cascades
    // it relies on.
    testDb = await withTestDb({ schema, migrationsFolder });
    pool = testDb.pool;
    db = testDb.db;
    // The parent automations every seeded run references.
    await pool.query(
      `INSERT INTO automations (id, name, definition)
       VALUES ('auto-1', 'One', '{}'), ('auto-2', 'Two', '{}')`,
    );
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE automation_runs CASCADE`);
  });

  afterAll(async () => {
    await testDb?.dispose();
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

  it("keeps every run holding an open lifecycle artifact, however old", async () => {
    // Two open incident artifacts for the same system: both incidents are
    // still open, so both are kept until their incident resolves.
    for (const id of ["inc-1", "inc-2"]) {
      await insertRun({ id, status: "success", finishedAt: OLD });
      await insertArtifact({
        runId: id,
        artifactType: "incident.incident",
        contextKey: null,
        key: "sys-1",
        lifecycleEntity: `incident:${id}`,
        createdAt: id === "inc-1" ? OLD : new Date("2026-01-02T00:00:00Z"),
      });
    }
    // The lifecycle closed it: nothing holds the run any more.
    await insertRun({ id: "inc-closed", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "inc-closed",
      artifactType: "incident.incident",
      contextKey: null,
      lifecycleEntity: "incident:inc-closed",
      createdAt: OLD,
      closedAt: OLD,
    });

    await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    expect(await remainingRuns()).toEqual(["inc-1", "inc-2"]);
  });

  it("keeps the newest open artifact per automation, type and key", async () => {
    // Without a context key, key sys-1: only the newer issue is what
    // find_artifact { key: subject } returns.
    await insertRun({ id: "k-old", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "k-old",
      artifactType: "jira.issue",
      contextKey: null,
      key: "sys-1",
      createdAt: OLD,
    });
    await insertRun({ id: "k-new", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "k-new",
      artifactType: "jira.issue",
      contextKey: null,
      key: "sys-1",
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });
    // Another automation's artifact of the same key is its own newest.
    await insertRun({ id: "k-other", automationId: "auto-2", status: "success", finishedAt: OLD });
    await insertArtifact({
      runId: "k-other",
      automationId: "auto-2",
      artifactType: "jira.issue",
      contextKey: null,
      key: "sys-1",
      createdAt: OLD,
    });

    await purgeFinishedRuns({ db, retentionDays: 90, now: NOW });

    expect(await remainingRuns()).toEqual(["k-new", "k-other"]);
  });

  it("migration 0018 backfills the key from the single subject system, else the context key", async () => {
    await pool.query(
      `INSERT INTO automation_runs (id, automation_id, trigger_id, trigger_event_id, trigger_payload, context_key, subject, status)
       VALUES
         ('one', 'auto-1', 't', 'e', '{}'::jsonb, 'ctx-1', '{"systems":["sys-1"]}'::jsonb, 'success'),
         ('many', 'auto-1', 't', 'e', '{}'::jsonb, 'ctx-2', '{"systems":["a","b"]}'::jsonb, 'success'),
         ('none', 'auto-1', 't', 'e', '{}'::jsonb, NULL, NULL, 'success')`,
    );
    for (const id of ["one", "many", "none"]) {
      await pool.query(
        `INSERT INTO automation_run_steps (id, run_id, action_path, action_kind) VALUES ($1, $2, 'a', 'action')`,
        [`${id}-s`, id],
      );
      await pool.query(
        `INSERT INTO automation_artifacts (id, automation_id, run_id, step_id, artifact_type, data, context_key)
         SELECT $1, 'auto-1', $1, $2, 'test.recorded', '{}'::jsonb, context_key FROM automation_runs WHERE id = $1`,
        [id, `${id}-s`],
      );
    }
    const migration = readFileSync(
      join(import.meta.dir, "..", "drizzle", "0018_bored_black_queen.sql"),
      "utf8",
    );
    // Only the data statement (the column adds already ran with the test
    // schema's migrations; the index statements are not under test here).
    const backfill = migration
      .split("--> statement-breakpoint")
      .find((statement) => statement.includes("UPDATE"));
    expect(backfill).toBeDefined();
    await pool.query(backfill!);
    await pool.query(backfill!); // idempotent
    const res = await pool.query(`SELECT id, key FROM automation_artifacts ORDER BY id`);
    expect(res.rows).toEqual([
      { id: "many", key: "ctx-2" },
      { id: "none", key: null },
      { id: "one", key: "sys-1" },
    ]);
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
