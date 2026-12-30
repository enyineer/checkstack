/**
 * Real-Postgres test of the run statistics and the retention job together: the
 * numbers of a window must be the same before and after the raw runs (and then
 * the hours) were folded away. Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { runRetentionJob } from "./retention-job";
import { readRunStats } from "./run-stats-query";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CHECK = "00000000-0000-4000-8000-0000000000a1";
const now = new Date();
const today = new Date(Math.floor(now.getTime() / DAY) * DAY);
const daysAgo = (days: number) => new Date(today.getTime() - days * DAY);

describe.skipIf(!isIntegrationEnabled())("run statistics over the retention tiers (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  const logger = createMockLogger();

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: resolve(import.meta.dir, "../drizzle") });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'it', 'it', '{}', 600)`,
      [CHECK],
    );
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE health_check_runs, health_check_aggregates, system_health_checks, health_check_state_transitions, health_check_announced_states, health_check_system_environments CASCADE",
    );
  });

  /** A run every ten minutes since `since`, down for the whole day `outage`, with its hourly summaries. */
  async function seed({ systemId, since, outage }: { systemId: string; since: Date; outage: Date }) {
    await testDb.pool.query(
      `INSERT INTO health_check_runs (id, configuration_id, system_id, environment_id, status, latency_ms, timestamp)
       SELECT gen_random_uuid(), $1, $2, env,
         (CASE WHEN env = 'prod' AND at >= $4::timestamp AND at < $4::timestamp + interval '1 day' THEN 'unhealthy' ELSE 'healthy' END)::health_check_status,
         100, at
       FROM generate_series($3::timestamp, $5::timestamp, interval '10 minutes') AS at, unnest(ARRAY['prod', 'dev']) AS env`,
      [CHECK, systemId, since.toISOString(), outage.toISOString(), now.toISOString()],
    );
    await testDb.pool.query(
      `INSERT INTO health_check_aggregates (configuration_id, system_id, environment_id, bucket_start, bucket_size,
         run_count, healthy_count, degraded_count, unhealthy_count, latency_sum_ms, avg_latency_ms, min_latency_ms, max_latency_ms, p95_latency_ms, tdigest_state)
       SELECT configuration_id, system_id, environment_id, date_trunc('hour', timestamp), 'hourly',
         count(*), count(*) FILTER (WHERE status = 'healthy'), 0, count(*) FILTER (WHERE status = 'unhealthy'),
         sum(latency_ms), 100, 100, 100, 100, jsonb_build_array(100, count(*))
       FROM health_check_runs WHERE system_id = $1 GROUP BY 1, 2, 3, 4`,
      [systemId],
    );
  }
  const assign = (systemId: string) =>
    testDb.pool.query("INSERT INTO system_health_checks (system_id, configuration_id) VALUES ($1, $2)", [systemId, CHECK]);
  const countRows = async (table: string, where = "true") =>
    Number((await testDb.pool.query(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)).rows[0].n);
  const stats = (overrides: Partial<Parameters<typeof readRunStats>[0]> = {}) =>
    readRunStats({
      db: testDb.db,
      filter: { systemIds: ["shop"], environmentIds: ["prod"] },
      groupBy: "systemId",
      startDate: daysAgo(40),
      // Whole UTC days: a folded day has no hours left to divide.
      endDate: daysAgo(-1),
      maxBuckets: 41,
      now,
      ...overrides,
    });

  /** Everything but the percentile, which a daily summary cannot give. */
  const countsOf = (all: Awaited<ReturnType<typeof stats>>) =>
    JSON.parse(JSON.stringify(all, (key, value) => (key === "p95LatencyMs" ? undefined : value)));

  it("keeps an outage in the uptime after its runs, and then its hours, are gone", async () => {
    await assign("shop");
    await seed({ systemId: "shop", since: daysAgo(40), outage: daysAgo(35) });
    const before = await stats();
    expect(before.shop?.total.unhealthy).toBe(144);

    await runRetentionJob({ db: testDb.db, logger });
    expect(await countRows("health_check_runs", `timestamp < now() - interval '8 days'`)).toBe(0);
    expect(await countRows("health_check_aggregates", "bucket_size = 'daily'")).toBeGreaterThan(0);

    const after = await stats();
    expect(countsOf(after)).toEqual(countsOf(before));
    // A day without a latency distribution gets no guess.
    expect(after.shop?.total.p95LatencyMs).toBeUndefined();
    expect(after.shop?.buckets[0]?.p95LatencyMs).toBeUndefined();
    expect(after.shop?.buckets.at(-2)?.p95LatencyMs).toBe(100);
    // A second pass finds nothing to fold and changes nothing.
    await runRetentionJob({ db: testDb.db, logger });
    expect(await stats()).toEqual(after);

    // Every run in the raw table would have been counted the same.
    expect(before.shop?.total.runCount).toBe(Math.floor((now.getTime() - daysAgo(40).getTime()) / 600_000) + 1);
    expect(before.shop?.total).toMatchObject({ avgLatencyMs: 100, minLatencyMs: 100, maxLatencyMs: 100, p95LatencyMs: 100 });
    expect(before.shop?.firstRunAt).toBe(daysAgo(40).toISOString());
  });

  it("counts every run once in a window that starts within an hour, and for fine buckets", async () => {
    await assign("shop");
    await seed({ systemId: "shop", since: daysAgo(12), outage: daysAgo(3) });
    await runRetentionJob({ db: testDb.db, logger });
    const startDate = new Date(daysAgo(5).getTime() + 25 * 60_000);
    const expected = await countRows(
      "health_check_runs",
      `environment_id = 'prod' AND timestamp >= '${startDate.toISOString()}'::timestamp`,
    );
    for (const maxBuckets of [1, 5, 1000]) {
      expect((await stats({ startDate, maxBuckets })).shop?.total.runCount).toBe(expected);
    }
  });

  it("applies the status, source and environment filters to old history too", async () => {
    await assign("shop");
    await seed({ systemId: "shop", since: daysAgo(12), outage: daysAgo(10) });
    await runRetentionJob({ db: testDb.db, logger });
    const total = async (filter: Parameters<typeof readRunStats>[0]["filter"]) =>
      (await stats({ filter, groupBy: undefined }))[""]?.total;
    expect(await total({ statusFilter: ["unhealthy"] })).toEqual({
      runCount: 144, healthy: 0, degraded: 0, unhealthy: 144, uptimePct: 0,
    });
    expect((await total({ environmentId: "dev" }))?.unhealthy).toBe(0);
    expect(await total({ environmentId: null })).toBeUndefined();
    expect(await total({ sourceFilter: "satellite-1" })).toBeUndefined();
    expect((await total({ sourceFilter: "local" }))?.unhealthy).toBe(144);
  });

  it("ages out the history of a check that is no longer assigned", async () => {
    await assign("shop");
    for (const systemId of ["shop", "removed"]) {
      await seed({ systemId, since: daysAgo(40), outage: daysAgo(35) });
      await testDb.pool.query(
        `INSERT INTO health_check_state_transitions (system_id, configuration_id, to_status, transitioned_at)
         VALUES ($1, $2, 'healthy', now() - interval '20 days')`,
        [systemId, CHECK],
      );
      await testDb.pool.query(
        `INSERT INTO health_check_announced_states (entity_id, system_id, state, announced_at)
         VALUES ($1, $1, '{}', now() - interval '20 days')`,
        [systemId],
      );
    }
    await runRetentionJob({ db: testDb.db, logger });
    for (const systemId of ["shop", "removed"]) {
      const mine = `system_id = '${systemId}'`;
      expect(await countRows("health_check_runs", `${mine} AND timestamp < now() - interval '8 days'`)).toBe(0);
      expect(await countRows("health_check_aggregates", `${mine} AND bucket_size = 'hourly' AND bucket_start < now() - interval '32 days'`)).toBe(0);
    }
    expect(await countRows("health_check_runs", "system_id = 'removed'")).toBeGreaterThan(0);
    for (const table of ["health_check_state_transitions", "health_check_announced_states"]) {
      expect(await countRows(table, "system_id = 'shop'")).toBe(1);
      expect(await countRows(table, "system_id = 'removed'")).toBe(0);
    }
  });

  it("an interrupted rollup counts no hour twice", async () => {
    await assign("shop");
    await seed({ systemId: "shop", since: daysAgo(40), outage: daysAgo(35) });
    const before = await stats();
    // The write of a day fails after other days were already written.
    await testDb.pool.query(
      `CREATE FUNCTION fail_daily() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
         IF NEW.bucket_size = 'daily' AND (SELECT count(*) FROM health_check_aggregates WHERE bucket_size = 'daily') >= 3
         THEN RAISE EXCEPTION 'connection lost'; END IF; RETURN NEW; END $$`,
    );
    await testDb.pool.query(
      "CREATE TRIGGER fail_daily BEFORE INSERT ON health_check_aggregates FOR EACH ROW EXECUTE FUNCTION fail_daily()",
    );
    await runRetentionJob({ db: testDb.db, logger });
    expect(await countRows("health_check_aggregates", "bucket_size = 'daily'")).toBe(0);
    await testDb.pool.query("DROP FUNCTION fail_daily CASCADE");
    await runRetentionJob({ db: testDb.db, logger });
    expect(countsOf(await stats())).toEqual(countsOf(before));
  });

  it("runs without a latency do not lower the average of an hourly summary", async () => {
    await assign("shop");
    // Ten runs in one hour, four of them ended before a latency was measured.
    await testDb.pool.query(
      `INSERT INTO health_check_aggregates (configuration_id, system_id, environment_id, bucket_start, bucket_size,
         run_count, healthy_count, degraded_count, unhealthy_count, latency_sum_ms, avg_latency_ms, min_latency_ms, max_latency_ms, p95_latency_ms, tdigest_state, latency_count)
       VALUES ($1, 'shop', 'prod', $2, 'hourly', 10, 6, 0, 4, 900, 90, 100, 200, 200, '[100, 3, 200, 3]', 6)`,
      [CHECK, daysAgo(10).toISOString()],
    );
    expect((await stats()).shop?.total).toMatchObject({ runCount: 10, avgLatencyMs: 150 });
  });

  it("the 95th percentile weighs every run, also where only hourly summaries are left", async () => {
    await assign("shop");
    // 100 ms, except for two hours of one old and one hour of one recent day.
    const slowOldDay = daysAgo(10);
    const slowRecentDay = daysAgo(3);
    await testDb.pool.query(
      `INSERT INTO health_check_runs (id, configuration_id, system_id, environment_id, status, latency_ms, timestamp)
       SELECT gen_random_uuid(), $1, 'shop', 'prod', 'healthy',
         CASE WHEN at >= $3::timestamp AND at < $3::timestamp + interval '2 hours' THEN 5000
              WHEN at >= $4::timestamp AND at < $4::timestamp + interval '1 hour' THEN 5000 ELSE 100 END, at
       FROM generate_series($2::timestamp, $5::timestamp, interval '1 minute') AS at`,
      [CHECK, daysAgo(12).toISOString(), slowOldDay.toISOString(), slowRecentDay.toISOString(), now.toISOString()],
    );
    await testDb.pool.query(
      `INSERT INTO health_check_aggregates (configuration_id, system_id, environment_id, bucket_start, bucket_size,
         run_count, healthy_count, degraded_count, unhealthy_count, latency_sum_ms, avg_latency_ms, min_latency_ms, max_latency_ms, p95_latency_ms, tdigest_state)
       SELECT configuration_id, system_id, environment_id, date_trunc('hour', timestamp), 'hourly',
         count(*), count(*), 0, 0, sum(latency_ms), avg(latency_ms), min(latency_ms), max(latency_ms), max(latency_ms),
         jsonb_build_array(min(latency_ms), count(*))
       FROM health_check_runs GROUP BY 1, 2, 3, 4`,
    );
    const window = { startDate: daysAgo(12), maxBuckets: 13 };
    const before = (await stats(window)).shop;
    await runRetentionJob({ db: testDb.db, logger });
    expect(await countRows("health_check_runs", `timestamp < now() - interval '8 days'`)).toBe(0);

    const after = (await stats(window)).shop;
    expect(after).toEqual(before);
    expect(after?.total).toMatchObject({ p95LatencyMs: 100, maxLatencyMs: 5000 });
    // Everything else is there without it.
    const without = (await stats({ ...window, percentiles: false })).shop;
    expect(without?.total.p95LatencyMs).toBeUndefined();
    expect(countsOf({ shop: without! })).toEqual(countsOf({ shop: after! }));
    const dayOf = (day: Date) => after?.buckets.find(({ start }) => start === day.toISOString())?.p95LatencyMs;
    // 120 of 1440 runs were slow, against 60 of 1440.
    expect(dayOf(slowOldDay)).toBe(5000);
    expect(dayOf(slowRecentDay)).toBe(100);
  });
});
