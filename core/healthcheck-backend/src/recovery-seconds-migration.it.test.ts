/**
 * Integration test (real Postgres) for `drizzle/0025_crazy_robbie_robertson.sql`
 * on POPULATED data: the dead `healthy.minSuccessCount` threshold becomes the
 * assignment's recovery time, and stored thresholds move to version 2.
 *
 * Gated behind `CHECKSTACK_IT=1`; see `core/test-utils-backend/src/with-test-db.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { isIntegrationEnabled } from "@checkstack/test-utils-backend";
import { stateThresholds } from "./state-thresholds-migrations";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const PG_URL =
  process.env.CHECKSTACK_IT_PG_URL ?? "postgres://checkstack:checkstack@localhost:5432/checkstack";
const SCHEMA = `it_hc_recovery_${crypto.randomUUID().replaceAll("-", "")}`;

/** The pre-0025 shape of the columns the migration reads and writes. */
const PRE_0025_DDL = [
  `CREATE TABLE "health_check_configurations" (id text PRIMARY KEY, interval_seconds integer NOT NULL)`,
  `CREATE TABLE "system_health_checks" (system_id text NOT NULL, configuration_id text NOT NULL
     REFERENCES "health_check_configurations"(id), state_thresholds jsonb,
     PRIMARY KEY (system_id, configuration_id))`,
];

const v1 = (data: Record<string, unknown>) => JSON.stringify({ version: 1, data });

describe.skipIf(!isIntegrationEnabled())("migration 0025: recovery time (real Postgres)", () => {
  let admin: Pool;
  let pool: Pool;

  const row = async (systemId: string) => {
    const result = await pool.query(
      `SELECT recovery_seconds, state_thresholds FROM "system_health_checks" WHERE system_id = $1`,
      [systemId],
    );
    return result.rows[0] as { recovery_seconds: number | null; state_thresholds: unknown };
  };

  beforeAll(async () => {
    admin = new Pool({ connectionString: PG_URL });
    await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
    pool = new Pool({ connectionString: PG_URL, options: `-c search_path=${SCHEMA}` });
    for (const statement of PRE_0025_DDL) await pool.query(statement);

    await pool.query(`INSERT INTO "health_check_configurations" VALUES
      ('every-minute', 60), ('every-5-min', 300), ('every-hour', 3600), ('every-10-s', 10)`);
    const consecutive = (n: unknown) =>
      v1({ mode: "consecutive", healthy: { minSuccessCount: n }, degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 5 } });
    await pool.query(
      `INSERT INTO "system_health_checks" VALUES
        ('three-successes', 'every-minute', $1),
        ('default-one', 'every-minute', $2),
        ('five-min-four', 'every-5-min', $3),
        ('hourly-forty', 'every-hour', $4),
        ('fast-two', 'every-10-s', $5),
        ('window', 'every-minute', $6),
        ('no-thresholds', 'every-minute', NULL),
        ('already-v2', 'every-minute', $7)`,
      [
        consecutive(3),
        consecutive(1),
        consecutive(4),
        consecutive(40),
        consecutive(2),
        v1({ mode: "window", windowSize: 10, degraded: { minFailureCount: 3 }, unhealthy: { minFailureCount: 7 } }),
        JSON.stringify({ version: 2, data: { mode: "consecutive", degraded: { minFailureCount: 2 }, unhealthy: { minFailureCount: 5 } } }),
      ],
    );

    const file = readFileSync(resolve(migrationsFolder, "0025_crazy_robbie_robertson.sql"), "utf8");
    for (const statement of file.replaceAll('"public".', "").split("--> statement-breakpoint")) {
      if (statement.trim() !== "") await pool.query(statement);
    }
  });

  afterAll(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA "${SCHEMA}" CASCADE`);
    await admin.end();
  });

  it("turns N consecutive successes into (N - 1) intervals of recovery time", async () => {
    expect((await row("three-successes")).recovery_seconds).toBe(120);
    expect((await row("five-min-four")).recovery_seconds).toBe(900);
  });

  it("clamps to the custom range (1 minute .. 24 hours)", async () => {
    expect((await row("fast-two")).recovery_seconds).toBe(60);
    expect((await row("hourly-forty")).recovery_seconds).toBe(86_400);
  });

  it("leaves the default (1 success), window mode and missing thresholds on Automatic", async () => {
    expect((await row("default-one")).recovery_seconds).toBeNull();
    expect((await row("window")).recovery_seconds).toBeNull();
    expect((await row("no-thresholds")).recovery_seconds).toBeNull();
  });

  it("rewrites stored thresholds to version 2 without the healthy block, keeping the rest", async () => {
    const stored = (await row("three-successes")).state_thresholds as {
      version: number;
      originalVersion: number;
      data: Record<string, unknown>;
    };
    expect(stored.version).toBe(2);
    expect(stored.originalVersion).toBe(1);
    expect(stored.data).toEqual({
      mode: "consecutive",
      degraded: { minFailureCount: 2 },
      unhealthy: { minFailureCount: 5 },
    });
    const window = (await row("window")).state_thresholds as { version: number; data: unknown };
    expect(window.version).toBe(2);
    expect(window.data).toEqual({
      mode: "window",
      windowSize: 10,
      degraded: { minFailureCount: 3 },
      unhealthy: { minFailureCount: 7 },
    });
    expect((await row("no-thresholds")).state_thresholds).toBeNull();
  });

  it("every migrated row reads through the current Versioned handler", async () => {
    const result = await pool.query(
      `SELECT state_thresholds FROM "system_health_checks" WHERE state_thresholds IS NOT NULL`,
    );
    for (const { state_thresholds } of result.rows) {
      const parsed = await stateThresholds.safeParse(state_thresholds);
      expect(parsed.success).toBe(true);
    }
  });
});
