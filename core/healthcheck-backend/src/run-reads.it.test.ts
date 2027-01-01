/**
 * Integration test (real Postgres): the set-based reads of the run history.
 *
 * Two things are pinned. The RESULTS equal what the straightforward aggregate
 * over the whole history returns, with null environments / sources, ties, paused
 * and disabled checks and checks without runs. And the COST stays that of the
 * result: on a table of 240 000 runs every read reads at most some thousand rows,
 * where a walk over one check's history reads more. Rows, not milliseconds, so
 * a slow CI machine cannot make it flaky.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { z } from "zod";
import {
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { HealthCheckRegistry, CollectorRegistry } from "@checkstack/healthcheck-backend-api";
import { readRunPairs, readRunSlices } from "./run-reads";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { latestTransitionPerEnvironment } from "./state-transitions";
import { createFailingSinceReader } from "./triage/failing-since";
import { latestFailureSql } from "./run-verdict-filters";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Ten checks of the busy system; 11 has no runs, 12 is paused, 13 disabled. */
const CHECKS = Array.from({ length: 10 }, (_, index) => id(index + 1));
const [NEVER_RAN, PAUSED, DISABLED] = [id(11), id(12), id(13)];
const BUSY = "busy";
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

const registry = {
  getStrategy: () => undefined,
  getStrategies: () => [],
  getStrategiesWithMeta: () => [],
} as unknown as HealthCheckRegistry;

interface PlanNode {
  "Relation Name"?: string;
  "Actual Rows": number;
  "Actual Loops": number;
  "Rows Removed by Filter"?: number;
  Plans?: PlanNode[];
}
const planNode: z.ZodType<PlanNode> = z.lazy(() =>
  z.object({
    "Relation Name": z.string().optional(),
    "Actual Rows": z.number(),
    "Actual Loops": z.number(),
    "Rows Removed by Filter": z.number().optional(),
    Plans: z.array(planNode).optional(),
  }),
);
const planSchema = z.array(z.object({ Plan: planNode }));

/** The rows of the history a plan read, kept or thrown away. */
function rowsRead(node: PlanNode): number {
  const own =
    node["Relation Name"] === "health_check_runs" ||
    node["Relation Name"] === "health_check_state_transitions"
      ? (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"]
      : 0;
  return (node.Plans ?? []).reduce((sum, child) => sum + rowsRead(child), own);
}

describe.skipIf(!isIntegrationEnabled())("run history reads (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;
  let queries: Array<{ text: string; params: unknown[] }> = [];
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
    db = drizzle(testDb.pool, {
      schema,
      logger: { logQuery: (text, params) => void queries.push({ text, params }) },
    });
    service = new HealthCheckService(db, registry, {} as unknown as CollectorRegistry);
    await db.insert(schema.healthCheckConfigurations).values(
      [...CHECKS, NEVER_RAN, PAUSED, DISABLED].map((configurationId) => ({
        id: configurationId,
        name: configurationId.slice(-2),
        strategyId: "s",
        config: {},
        intervalSeconds: 60,
        paused: configurationId === PAUSED,
      })),
    );
    await db.insert(schema.systemHealthChecks).values(
      [...CHECKS, NEVER_RAN, PAUSED, DISABLED].map((configurationId) => ({
        systemId: BUSY,
        configurationId,
        enabled: configurationId !== DISABLED,
        satelliteIds: configurationId === CHECKS[0] ? ["sat"] : null,
      })),
    );
    // 240 000 runs, one a minute, newest at minute 6000: prod and staging from
    // the core, check 01 also from a satellite, check 03 also without an
    // environment. Check 01 never succeeded in prod, check 02 fails since
    // minute 1000, everything else fails now and then.
    await db.execute(sql`
      insert into health_check_runs
        (configuration_id, system_id, environment_id, source_id, source_label, status, "timestamp", result)
      select c.id, ${BUSY}, slice.env, slice.src, slice.src,
        (case
          when c.name = '01' and slice.env = 'prod' and slice.src is null then 'unhealthy'
          when c.name = '02' and n.minute >= 1000 then 'unhealthy'
          when (n.minute * 7919) % 500 = 13 then 'degraded'
          else 'healthy'
        end)::health_check_status,
        timestamp '2026-01-01' + n.minute * interval '1 minute',
        jsonb_build_object('minute', n.minute, 'padding', repeat('x', 300))
      from health_check_configurations c
      cross join (values ('prod', null), ('staging', null), ('prod', 'sat'), (null, null)) slice(env, src)
      cross join generate_series(1, 6000) n(minute)
      where c.name <= '10'
        and (slice.src is null or c.name = '01')
        and (slice.env is not null or c.name = '03')
        and (c.name not in ('12', '13'))
    `);
    await db.execute(sql`
      insert into health_check_runs (configuration_id, system_id, status, "timestamp")
      select c.id, ${BUSY}, 'unhealthy', timestamp '2026-01-01' + interval '1 minute'
      from health_check_configurations c where c.name in ('12', '13')
    `);
    await db.execute(sql`
      insert into health_check_state_transitions
        (system_id, configuration_id, environment_id, to_status, transitioned_at)
      select ${BUSY}, ${CHECKS[0]}::uuid, (array['prod', 'staging', null])[1 + n % 3],
        (array['healthy', 'unhealthy'])[1 + n % 2]::health_check_status,
        timestamp '2026-01-01' + n * interval '1 second'
      from generate_series(1, 30000) n
    `);
    await db.execute(sql`analyze`);
  }, 120_000);

  afterAll(async () => {
    await testDb?.dispose();
  });

  it("finds the same slices, newest and newest healthy runs as a full aggregate", async () => {
    const { rows } = await db.execute(sql`
      select configuration_id, environment_id, source_id,
        max("timestamp")::text as newest,
        max("timestamp") filter (where status = 'healthy')::text as healthy
      from health_check_runs group by 1, 2, 3
      order by 1, environment_id nulls last, source_id nulls last
    `);
    const text = (date: Date | null) =>
      date === null ? null : date.toISOString().replace("T", " ").replace(".000Z", "");
    const slices = await readRunSlices({
      db,
      pairs: [...CHECKS, NEVER_RAN, PAUSED, DISABLED]
        .toSorted()
        .map((configurationId) => ({ systemId: BUSY, configurationId })),
      withLastHealthy: true,
    });
    expect(
      slices
        .toSorted((a, b) => a.configurationId.localeCompare(b.configurationId))
        .map((slice) => ({
          configuration_id: slice.configurationId,
          environment_id: slice.environmentId,
          source_id: slice.sourceId,
          newest: text(slice.newestAt),
          healthy: text(slice.lastHealthyAt),
        })),
    ).toEqual(rows as never);
  });

  it("finds the (system, check) pairs that have runs", async () => {
    const all = await readRunPairs({ db });
    const listed = await readRunPairs({ db, systemIds: [BUSY, "unknown"] });
    expect(all).toHaveLength(12);
    expect(listed).toEqual(all);
    expect(await service.getRunSystemIds()).toEqual([BUSY]);
    expect((await service.getEnvironmentIdsBySystem([BUSY])).get(BUSY)?.toSorted()).toEqual([
      "prod",
      "staging",
    ]);
  });

  it("finds the newest transition of every environment, the env-less one included", async () => {
    const newest = await latestTransitionPerEnvironment({ db, systemId: BUSY });
    expect(
      newest
        .map(({ environmentId, toStatus, at: when }) => ({
          environmentId,
          toStatus,
          seconds: (when.getTime() - at(0).getTime()) / 1000,
        }))
        .toSorted((a, b) => a.seconds - b.seconds),
    ).toEqual([
      { environmentId: "staging", toStatus: "healthy", seconds: 29_998 },
      { environmentId: null, toStatus: "unhealthy", seconds: 29_999 },
      { environmentId: "prod", toStatus: "healthy", seconds: 30_000 },
    ]);
    expect(await latestTransitionPerEnvironment({ db, systemId: "unknown" })).toEqual([]);
  });

  it("keeps paused, disabled and never-run checks as they were", async () => {
    const status = await service.getSystemHealthStatus(BUSY);
    const byCheck = new Map(status.checkStatuses.map((check) => [check.configurationId, check]));
    expect(byCheck.has(PAUSED)).toBe(false);
    expect(byCheck.has(DISABLED)).toBe(false);
    expect(byCheck.get(NEVER_RAN)).toMatchObject({ status: "unknown", runsConsidered: 0 });
    expect(byCheck.get(CHECKS[0]!)).toMatchObject({ status: "unhealthy", sliceCount: 3 });
    // The env-less runs of a check that fans out do not count.
    expect(byCheck.get(CHECKS[2]!)).toMatchObject({ status: "healthy", sliceCount: 2 });

    const overview = await service.getSystemHealthOverview(BUSY);
    const checks = new Map(overview.checks.map((check) => [check.configurationId, check]));
    expect(checks.get(NEVER_RAN)).toMatchObject({ status: "healthy", recentRuns: [] });
    expect(checks.get(NEVER_RAN)?.perEnvironment).toMatchObject([
      { environmentId: null, sourceId: null, recentRuns: [] },
    ]);
    expect(checks.get(PAUSED)).toMatchObject({ paused: true });
    const first = checks.get(CHECKS[0]!);
    expect(first?.recentRuns).toHaveLength(25);
    expect(first?.recentRuns.at(-1)?.timestamp).toEqual(at(6000));
    expect(first?.lastSuccessfulRunAt).toEqual(at(6000));
    const prod = first?.perEnvironment.find(
      (slice) => slice.environmentId === "prod" && slice.sourceId === null,
    );
    expect(prod?.status).toBe("unhealthy");
    expect(prod?.lastSuccessfulRunAt).toBeUndefined();
  });

  it("starts each failing streak after the environment's last success", async () => {
    const since = await createFailingSinceReader({ db }).readFailingSince({
      systemIds: [BUSY],
      configurationIds: CHECKS,
      now: at(6000),
    });
    expect(since.get(`${BUSY}|${CHECKS[1]}|prod`)).toBe(at(1000).toISOString());
    // The satellite of check 01 succeeds in prod, so its streak starts there.
    expect(since.has(`${BUSY}|${CHECKS[0]}|prod`)).toBe(false);
    expect(since.has(`${BUSY}|${CHECKS[3]}|prod`)).toBe(false);
  });

  /** The history rows each query of `run` reads, by the query. */
  async function rowsReadBy(run: () => Promise<unknown>) {
    queries = [];
    await run();
    const captured = queries.filter(({ text }) => /^\s*(select|with)/i.test(text));
    expect(captured.length).toBeGreaterThan(0);
    const read: Array<{ text: string; rows: number }> = [];
    for (const { text, params } of captured) {
      const { rows } = await testDb.pool.query(
        `explain (analyze, format json) ${text}`,
        params,
      );
      const [explained] = planSchema.parse(rows[0]?.["QUERY PLAN"]);
      read.push({ text, rows: rowsRead(explained!.Plan) });
    }
    return read;
  }

  it("costs what the result costs, not what the history costs", async () => {
    const read = [
      ...(await rowsReadBy(() => service.getSystemHealthOverview(BUSY))),
      ...(await rowsReadBy(() => service.getSystemHealthStatus(BUSY))),
      ...(await rowsReadBy(() => service.getRunSystemIds())),
      ...(await rowsReadBy(() => service.getEnvironmentIdsBySystem([BUSY]))),
      ...(await rowsReadBy(() => latestTransitionPerEnvironment({ db, systemId: BUSY }))),
      ...(await rowsReadBy(() =>
        createFailingSinceReader({ db }).readFailingSince({
          systemIds: [BUSY],
          configurationIds: CHECKS,
          now: at(6000),
        }),
      )),
      ...(await rowsReadBy(async () => {
        await db
          .select({ id: schema.healthCheckRuns.id })
          .from(schema.healthCheckRuns)
          .where(
            latestFailureSql({
              checks: [CHECKS[0]!, CHECKS[1]!].map((configurationId) => ({
                configurationId,
                systemId: BUSY,
              })),
            }),
          );
      })),
    ];
    // Every check has 6 000 runs per location: a walk over one history reads
    // more than that, while the largest result here (the slice windows) is some
    // hundred runs.
    expect(read.filter(({ rows }) => rows > 4000)).toEqual([]);
  }, 60_000);
});
