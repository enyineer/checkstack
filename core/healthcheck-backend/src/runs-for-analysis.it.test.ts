/**
 * Real-Postgres guard for `getRunsForAnalysis`: which runs the anomaly engine
 * learns from. Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { isIntegrationEnabled, withTestDb, type TestDb } from "@checkstack/test-utils-backend";
import type { CollectorRegistry, HealthCheckRegistry } from "@checkstack/healthcheck-backend-api";
import * as schema from "./schema";
import { HealthCheckService } from "./service";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");

const CHECK = crypto.randomUUID();
const OTHER_CHECK = crypto.randomUUID();
const START = new Date("2026-06-01T00:00:00.000Z");

let testDb: TestDb<typeof schema>;
let service: HealthCheckService;

/** One run per minute; `n` counts the minutes since START. */
async function insertRuns({
  systemId,
  configurationId,
  minutes,
  environments,
}: {
  systemId: string;
  configurationId: string;
  minutes: number;
  environments: (string | null)[];
}) {
  await testDb.pool.query(
    `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
     VALUES ($1::uuid, 'check ' || $1, 'it', '{}', 60) ON CONFLICT DO NOTHING`,
    [configurationId],
  );
  await testDb.pool.query(
    `INSERT INTO system_health_checks (system_id, configuration_id, enabled) VALUES ($1, $2, true)`,
    [systemId, configurationId],
  );
  for (const [index, environmentId] of environments.entries()) {
    await testDb.pool.query(
      `INSERT INTO health_check_runs
         (id, configuration_id, system_id, environment_id, status, latency_ms, result, timestamp)
       SELECT gen_random_uuid(), $1, $2, $3, 'healthy', 10, jsonb_build_object('n', n),
              $4::timestamp + make_interval(mins => n, secs => $5)
       FROM generate_series(0, $6 - 1) AS n`,
      [configurationId, systemId, environmentId, "2026-06-01 00:00:00", index, minutes],
    );
  }
}

describe.skipIf(!isIntegrationEnabled())("runs for analysis (shared Postgres)", () => {
  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    service = new HealthCheckService(
      testDb.db,
      {} as unknown as HealthCheckRegistry,
      {} as unknown as CollectorRegistry,
    );
    await insertRuns({
      systemId: "s1",
      configurationId: CHECK,
      minutes: 1000,
      environments: ["prod", "staging"],
    });
    await insertRuns({
      systemId: "s2",
      configurationId: CHECK,
      minutes: 100,
      environments: [null],
    });
    await insertRuns({
      systemId: "s1",
      configurationId: OTHER_CHECK,
      minutes: 100,
      environments: [null],
    });
  });

  afterAll(async () => {
    await testDb?.dispose();
  });

  const minutesOf = async (args: Parameters<HealthCheckService["getRunsForAnalysis"]>[0]) => {
    const assignments = await service.getRunsForAnalysis(args);
    return new Map(
      assignments.map(({ systemId, configurationId, runs }) => [
        `${systemId}/${configurationId === CHECK ? "check" : "other"}`,
        runs.map(({ environmentId, result }) => ({ environmentId, n: Number(result?.n) })),
      ]),
    );
  };

  it("takes the newest runs unless told otherwise", async () => {
    const runs = (await minutesOf({ startDate: START, limitPerAssignment: 10 })).get("s1/check");
    expect(runs).toHaveLength(10);
    expect(runs?.at(-1)?.n).toBe(995);
  });

  it("spreads an even sample over the whole period, in every environment", async () => {
    const runs =
      (await minutesOf({ startDate: START, limitPerAssignment: 200, sample: "even" })).get(
        "s1/check",
      ) ?? [];
    for (const environmentId of ["prod", "staging"]) {
      const minutes = runs.filter((run) => run.environmentId === environmentId).map(({ n }) => n);
      expect(minutes).toHaveLength(100);
      // Newest first, the newest run included, back to the start of the period.
      expect(minutes[0]).toBe(999);
      expect(minutes.at(-1)).toBeLessThan(10);
      expect(new Set(minutes.slice(1).map((n, index) => minutes[index]! - n))).toEqual(
        new Set([10]),
      );
    }
  });

  it("returns every run of a period that holds fewer than the limit", async () => {
    const runs = await minutesOf({ startDate: START, sample: "even" });
    expect(runs.get("s2/check")).toHaveLength(100);
    expect(runs.get("s2/check")?.every((run) => run.environmentId === null)).toBe(true);
  });

  it("uses the period of the check, and that of the system over it", async () => {
    const at = (minute: number) => new Date(START.getTime() + minute * 60_000);
    const runs = await minutesOf({
      startDate: at(5000),
      limitPerAssignment: 1000,
      sample: "even",
      periods: [
        { configurationId: CHECK, startDate: at(90) },
        { configurationId: CHECK, systemId: "s1", startDate: at(980) },
      ],
    });
    expect(runs.get("s2/check")).toHaveLength(10);
    expect(runs.get("s1/check")).toHaveLength(40);
    expect(runs.get("s1/other")).toEqual([]);
  });
});
