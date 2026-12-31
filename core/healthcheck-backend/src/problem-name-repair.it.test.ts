/**
 * Real-Postgres test of the correction of stored problem wording: the upgrade
 * step repairs open AND closed problems that stored an id as a name, and a
 * second run changes nothing.
 *
 * Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { defaultProblemStory } from "@checkstack/problems-common";
import { healthCheckProblem, type HealthCheckProblemEvidence } from "@checkstack/healthcheck-common";
import {
  createProblemsTestEnv,
  problemsMigrationsFolder,
  problemsSchema,
} from "@checkstack/problems-backend/testing";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import { repairHealthProblemNames } from "./problem-name-repair";
import * as schema from "./schema";

const CHECK = "00000000-0000-4000-8000-0000000000c1";
const ENVIRONMENT = "366361b6-e49a-421f-80e0-1c1265752cb7";

describe.skipIf(!isIntegrationEnabled())("repairing stored problem names (real Postgres)", () => {
  let checks: TestDb<typeof schema>;
  let problems: TestDb<typeof problemsSchema>;

  beforeAll(async () => {
    checks = await withTestDb({ schema, migrationsFolder: resolve(import.meta.dir, "../drizzle") });
    problems = await withTestDb({ schema: problemsSchema, migrationsFolder: problemsMigrationsFolder });
    await checks.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'Checkout HTTP', 'it', '{}', 60)`,
      [CHECK],
    );
  });
  afterAll(async () => {
    await checks?.dispose();
    await problems?.dispose();
  });

  it("names open and closed problems, once", async () => {
    const now = { value: new Date("2026-06-01T00:00:00Z") };
    const env = createProblemsTestEnv({ db: problems.db, now });
    const handle = env
      .extensionPointsFor({ pluginId: "healthcheck" })
      .kinds.register({ kind: healthCheckProblem });
    const evidence: HealthCheckProblemEvidence = {
      checkName: "Checkout HTTP",
      systemName: "Checkout API",
      environmentName: ENVIRONMENT,
      status: "unhealthy",
      runStatus: "unhealthy",
      runAt: "2026-06-01T00:00:00.000Z",
      latencyMs: null,
      sourceLabel: null,
      failure: null,
      collectors: [],
    };
    for (const systemId of ["closed", "open"]) {
      await handle.report({
        key: { configurationId: CHECK, systemId, environmentId: ENVIRONMENT },
        condition: "bad",
        severity: "critical",
        title: `Checkout HTTP failing on Checkout API (${ENVIRONMENT})`,
        evidence,
        story: defaultProblemStory({ title: "Checkout failing", summary: null }),
        observedAt: now.value,
      });
    }
    await handle.closeActive({
      key: { configurationId: CHECK, systemId: "closed", environmentId: ENVIRONMENT },
      reason: "removed",
    });
    const repair = () =>
      repairHealthProblemNames({
        db: checks.db,
        handle,
        catalogClient: {
          listSystems: async () => ({ systems: [] }),
          listEnvironments: async () => [{ id: ENVIRONMENT, name: "Production" }],
        } as never,
      });

    expect(await repair()).toBe(2);
    const rows = await problems.pool.query("SELECT state, title, evidence_at_open FROM problems");
    expect(rows.rows.map((row) => row.state).toSorted()).toContain("closed");
    for (const row of rows.rows) {
      // The stored system name was a real one, so it stays.
      expect(row.title).toBe("Checkout HTTP failing on Checkout API (Production)");
      expect(row.evidence_at_open.environmentName).toBe("Production");
    }
    const notes = await problems.pool.query("SELECT note FROM problem_events WHERE type = 'opened'");
    expect(JSON.stringify(notes.rows)).not.toContain(ENVIRONMENT);
    expect(await repair()).toBe(0);
  });
});
