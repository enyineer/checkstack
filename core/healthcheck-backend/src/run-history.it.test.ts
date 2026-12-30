/**
 * Real-Postgres test of what run history keeps and reports: latency averages,
 * chart tiers, paging order, state-transition pruning and the daily rollup.
 * Gated on CHECKSTACK_IT.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import type { CollectorRegistry, HealthCheckRegistry } from "@checkstack/healthcheck-backend-api";
import * as schema from "./schema";
import { incrementHourlyAggregate } from "./realtime-aggregation";
import { pruneStateTransitions, runRetentionJob } from "./retention-job";
import { HealthCheckService } from "./service";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CHECK = "00000000-0000-4000-8000-0000000000b1";

describe.skipIf(!isIntegrationEnabled())("run history (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: resolve(import.meta.dir, "../drizzle") });
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'it', 'it', '{}', 600)`,
      [CHECK],
    );
    service = new HealthCheckService(
      testDb.db,
      { getStrategy: () => undefined } as unknown as HealthCheckRegistry,
      { getCollector: () => undefined } as unknown as CollectorRegistry,
    );
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    await testDb.pool.query(
      "TRUNCATE health_check_runs, health_check_aggregates, system_health_checks, health_check_state_transitions CASCADE",
    );
  });

  async function record({ at, latencyMs }: { at: Date; latencyMs?: number }) {
    await testDb.db.insert(schema.healthCheckRuns).values({
      configurationId: CHECK,
      systemId: "s1",
      status: "healthy",
      latencyMs,
      timestamp: at,
    });
    await incrementHourlyAggregate({
      db: testDb.db,
      configurationId: CHECK,
      systemId: "s1",
      status: "healthy",
      latencyMs,
      runTimestamp: at,
    });
  }

  const chart = ({ start, end, points }: { start: Date; end: Date; points: number }) =>
    service.getAggregatedHistory(
      { systemId: "s1", configurationId: CHECK, startDate: start, endDate: end, targetPoints: points },
      { includeAggregatedResult: false },
    );

  it("averages the latency over the runs that have one", async () => {
    const hour = new Date(Math.floor(Date.now() / HOUR) * HOUR - 2 * HOUR);
    for (const [minute, latencyMs] of [undefined, 200, undefined, 100].entries()) {
      await record({ at: new Date(hour.getTime() + minute * 60_000), latencyMs });
    }
    const [row] = await testDb.db.select().from(schema.healthCheckAggregates);
    expect(row).toMatchObject({ runCount: 4, latencyCount: 2, avgLatencyMs: 150, minLatencyMs: 100, maxLatencyMs: 200 });

    await testDb.pool.query("DELETE FROM health_check_runs");
    const { buckets } = await chart({ start: hour, end: new Date(hour.getTime() + HOUR), points: 1 });
    expect(buckets[0]).toMatchObject({ runCount: 4, avgLatencyMs: 150 });
  });

  it("counts every run once where raw runs end inside a chart bucket", async () => {
    const day = new Date(Math.floor(Date.now() / DAY) * DAY - 10 * DAY);
    for (let hour = 0; hour < 36; hour++) {
      await record({ at: new Date(day.getTime() + hour * HOUR + 60_000), latencyMs: 10 });
    }
    // The raw retention cutoff falls inside the hour 20.
    await testDb.pool.query("DELETE FROM health_check_runs WHERE timestamp < $1", [
      new Date(day.getTime() + 20 * HOUR + 30_000).toISOString().replace("Z", ""),
    ]);
    const { buckets } = await chart({ start: day, end: new Date(day.getTime() + 36 * HOUR), points: 1 });
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.runCount).toBe(36);
  });

  it("pages runs with the same timestamp without repeating one", async () => {
    const at = new Date(Date.now() - HOUR);
    await testDb.db.insert(schema.healthCheckRuns).values(
      Array.from({ length: 30 }, () => ({
        configurationId: CHECK,
        systemId: "s1",
        status: "healthy" as const,
        timestamp: at,
      })),
    );
    for (const sortOrder of ["asc", "desc"] as const) {
      const ids: string[] = [];
      for (let offset = 0; offset < 30; offset += 7) {
        const { runs } = await service.getHistory({ systemId: "s1", limit: 7, offset, sortOrder });
        ids.push(...runs.map((run) => run.id));
      }
      expect(ids).toEqual(ids.toSorted((a, b) => (sortOrder === "asc" ? a.localeCompare(b) : b.localeCompare(a))));
      expect(new Set(ids).size).toBe(30);
    }
  });

  it("keeps the newest state transition of every environment", async () => {
    const ago = (days: number) => new Date(Date.now() - days * DAY);
    const row = (environmentId: string | null, days: number) => ({
      systemId: "s1",
      configurationId: CHECK,
      environmentId,
      toStatus: "unhealthy" as const,
      transitionedAt: ago(days),
    });
    await testDb.db
      .insert(schema.healthCheckStateTransitions)
      .values([row("prod", 40), row("prod", 30), row("staging", 1), row(null, 20)]);
    await pruneStateTransitions({ db: testDb.db, systemId: "s1", rawRetentionDays: 7 });
    const left = await testDb.db.select().from(schema.healthCheckStateTransitions);
    expect(left.map((r) => r.environmentId ?? "-").toSorted()).toEqual(["-", "prod", "staging"]);
  });

  it("keeps the hours when adding them to their day fails", async () => {
    const day = new Date(Math.floor(Date.now() / DAY) * DAY - 40 * DAY);
    await record({ at: new Date(day.getTime() + HOUR), latencyMs: 100 });
    await record({ at: new Date(day.getTime() + 2 * HOUR), latencyMs: 300 });
    await testDb.pool.query("DELETE FROM health_check_runs");
    await testDb.pool.query(
      "ALTER TABLE health_check_aggregates ADD CONSTRAINT no_days CHECK (bucket_size <> 'daily')",
    );
    const run = () => runRetentionJob({ db: testDb.db, logger: createMockLogger() });
    await run();
    expect(await testDb.db.select().from(schema.healthCheckAggregates)).toHaveLength(2);

    await testDb.pool.query("ALTER TABLE health_check_aggregates DROP CONSTRAINT no_days");
    await run();
    await run();
    const rows = await testDb.db.select().from(schema.healthCheckAggregates);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bucketSize: "daily", runCount: 2, latencyCount: 2, avgLatencyMs: 200 });
  });

  it("corrects the average of hourly summaries stored before the latency count", async () => {
    await testDb.pool.query(
      `INSERT INTO health_check_aggregates (configuration_id, system_id, bucket_start, bucket_size,
         run_count, healthy_count, degraded_count, unhealthy_count, latency_sum_ms, avg_latency_ms, tdigest_state)
       VALUES ($1, 's1', '2026-01-01T00:00:00Z', 'hourly', 10, 10, 0, 0, 900, 90, '[100, 3, 200, 3]'),
              ($1, 's1', '2026-01-01T01:00:00Z', 'daily', 10, 10, 0, 0, 900, 90, NULL)`,
      [CHECK],
    );
    const folder = resolve(import.meta.dir, "../drizzle");
    const file = readdirSync(folder).find((name) => name.startsWith("0031_"))!;
    const statements = readFileSync(resolve(folder, file), "utf8").split("--> statement-breakpoint");
    await testDb.pool.query("ALTER TABLE health_check_aggregates DROP COLUMN latency_count");
    for (const statement of statements) await testDb.pool.query(statement);

    const { rows } = await testDb.pool.query(
      "SELECT bucket_size, latency_count, avg_latency_ms FROM health_check_aggregates ORDER BY bucket_start",
    );
    expect(rows).toEqual([
      { bucket_size: "hourly", latency_count: 6, avg_latency_ms: 150 },
      { bucket_size: "daily", latency_count: null, avg_latency_ms: 90 },
    ]);
  });
});
