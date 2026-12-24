/**
 * Integration test (real Postgres) of the push run recorder: a received ping
 * and a synthesized missed call go through the SAME post-run path as a pulled
 * run (rules, run row, hourly aggregate), a failed-ping rule turns the run
 * unhealthy WITHOUT being a transport error, the run of a missed call is
 * stamped at its deadline, and a paused check / a system in maintenance /
 * a removed assignment records nothing.
 *
 * The push strategy here is a minimal stand-in (the real one lives in
 * healthcheck-push-backend, which this core package must not import).
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { z } from "zod";
import {
  defineCollectorResult,
  defineTransportPlugin,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import type { TransportClient } from "@checkstack/common";
import {
  HealthCheckStrategyBase,
  VersionedAggregated,
  aggregatedRate,
  baseStrategyConfigSchema,
  mergeRate,
  type ConnectedClient,
  type CollectorResult,
  type CollectorStrategy,
  type HealthCheckMergeResultParams,
  type InferAggregatedResult,
} from "@checkstack/healthcheck-backend-api";
import { healthResultBoolean, healthResultSchema, healthResultString } from "@checkstack/healthcheck-common";
import { createHealthCheckRegistries } from "@checkstack/healthcheck-execution";
import { definePluginMetadata } from "@checkstack/common";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { createPushRunRecorder } from "./push-run-recorder";

const meta = definePluginMetadata(testPluginMetadata({ pluginId: "healthcheck-pushstub" }));
const CONFIG_ID = "00000000-0000-4000-8000-0000000000e1";
const SYSTEM_ID = "sys-1";

interface Observation {
  status: "ok" | "fail";
}
type StubClient = TransportClient<Record<string, never>, Observation>;
const stubTransport = defineTransportPlugin<StubClient>({ pluginMetadata: meta });

const resultSchema = healthResultSchema({
  status: healthResultString({ "x-chart-type": "status", "x-chart-label": "Status", "x-anomaly-enabled": false }),
  ok: healthResultBoolean({ "x-chart-type": "boolean", "x-chart-label": "Ok", "x-anomaly-enabled": false }),
});
const aggregatedFields = {
  successRate: aggregatedRate({ "x-chart-type": "gauge", "x-chart-label": "Rate", "x-chart-unit": "%", "x-anomaly-enabled": false }),
};

class StubStrategy extends HealthCheckStrategyBase<
  z.infer<typeof baseStrategyConfigSchema>,
  StubClient,
  { connected: boolean },
  typeof aggregatedFields
> {
  id = "push";
  category = "other" as const;
  connectionIsTheCheck = false;
  example = "a job";
  label = "Stub push";
  transport = stubTransport;
  capabilities = { execution: "push" as const };
  config = new Versioned({ version: 1, schema: baseStrategyConfigSchema });
  aggregatedResult = new VersionedAggregated({ version: 1, fields: aggregatedFields });
  expectedIntervalSeconds = () => 86_400;
  protected connect(): Promise<ConnectedClient<StubClient>> {
    return Promise.reject(new Error("never probed"));
  }
  createObservationClient = (observation: unknown): ConnectedClient<StubClient> => ({
    client: { exec: async () => observation as Observation },
    close: async () => {},
  });
  mergeResult() {
    return { successRate: mergeRate({ existing: undefined, success: true }) };
  }
}

class StubCollector implements CollectorStrategy<StubClient, Record<string, never>, z.infer<typeof resultSchema>, typeof aggregatedFields> {
  id = "ping";
  label = "Stub ping";
  instanceNoun = { singular: "ping", plural: "pings" };
  supportedPlugins = [stubTransport];
  config = new Versioned({ version: 1, schema: z.object({}) as unknown as z.ZodType<Record<string, never>> });
  result = new Versioned({ version: 1, schema: resultSchema });
  resultContract = defineCollectorResult({
    schema: resultSchema,
    assertable: { status: { label: "Status", symptom: "had an unexpected value", kind: "enum" }, ok: { label: "Ok", symptom: "reported a failure", kind: "boolean" } },
  });
  aggregatedResult = new VersionedAggregated({ version: 1, fields: aggregatedFields });
  async execute({ client }: { client: StubClient }): Promise<CollectorResult<z.infer<typeof resultSchema>>> {
    const observation = await client.exec({});
    return { result: { status: observation.status, ok: observation.status === "ok" } };
  }
  mergeResult({
    existing,
    run,
  }: HealthCheckMergeResultParams<
    InferAggregatedResult<typeof aggregatedFields>,
    z.infer<typeof resultSchema>
  >) {
    return {
      successRate: mergeRate({ existing: existing?.successRate, success: run.metadata?.ok }),
    };
  }
}

const rulesOkOnly = [{ id: "r1", field: "status", operator: "equals", value: "ok", severity: "unhealthy" }];

describe.skipIf(!isIntegrationEnabled())("push run recorder (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let recorder: ReturnType<typeof createPushRunRecorder>["recorder"];
  let inMaintenance = false;
  let registriesRef!: ReturnType<typeof createHealthCheckRegistries>;

  const runs = async () =>
    (
      await testDb.pool.query<{ status: string; timestamp: Date; result: Record<string, unknown> }>(
        "SELECT status, timestamp, result FROM health_check_runs ORDER BY timestamp, id",
      )
    ).rows;
  const slice = { configurationId: CONFIG_ID, systemId: SYSTEM_ID, environmentId: null };

  beforeAll(async () => {
    testDb = await withTestDb({
      schema,
      migrationsFolder: resolve(import.meta.dir, "../drizzle"),
    });
    const registries = createHealthCheckRegistries();
    registriesRef = registries;
    registries.strategyPoint({ plugin: meta }).register(new StubStrategy());
    registries.collectorPoint({ plugin: meta }).register(new StubCollector() as never);

    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, collectors, interval_seconds)
       VALUES ($1, 'Nightly backup', 'healthcheck-pushstub.push', '{}'::jsonb, $2::jsonb, 60)`,
      [
        CONFIG_ID,
        JSON.stringify([
          { id: "item-1", collectorId: "healthcheck-pushstub.ping", config: {}, assertions: rulesOkOnly },
        ]),
      ],
    );
    await testDb.pool.query(
      `INSERT INTO system_health_checks (system_id, configuration_id, environment_ids) VALUES ($1, $2, '[]'::jsonb)`,
      [SYSTEM_ID, CONFIG_ID],
    );

    const logger = createMockLogger() as never;
    const service = new HealthCheckService(testDb.db, registries.strategies, registries.collectors);
    const built = createPushRunRecorder();
    built.bind({
      db: testDb.db,
      service,
      cache: { reconcile: async () => {} } as never,
      signalService: { broadcast: async () => {} } as never,
      getHealthEntity: () => undefined,
      getEmitHook: () => undefined,
      registry: registries.strategies,
      collectorRegistry: registries.collectors,
      advisoryLock: { withXactLock: async ({ fn }: { fn: () => Promise<unknown> }) => fn() } as never,
      logger,
      catalogClient: {
        getSystem: async () => ({ id: SYSTEM_ID, name: "Billing", metadata: {} }),
        resolveSystemEnvironments: async () => [],
      } as never,
      maintenanceClient: { hasActiveMaintenance: async () => ({ active: inMaintenance }) } as never,
    });
    recorder = built.recorder;
  });

  afterAll(async () => {
    await testDb.dispose();
  });

  it("an ok ping records a healthy run stamped at the ping time, with its aggregate", async () => {
    const at = new Date(Date.now() - 3 * 3600_000);
    const recorded = await recorder.recordObservedRun({ slice, observation: { status: "ok" }, observedAt: at });
    expect(recorded).toEqual({ status: "healthy" });
    const [run] = await runs();
    expect(run?.status).toBe("healthy");
    expect(run?.timestamp.getTime()).toBe(at.getTime());
    const aggregates = await testDb.pool.query("SELECT count(*)::int AS n FROM health_check_aggregates");
    expect(aggregates.rows[0].n).toBeGreaterThan(0);
  });

  it("a fail ping is graded by the rule: unhealthy, with the rule's message and NO transport error", async () => {
    const recorded = await recorder.recordObservedRun({
      slice,
      observation: { status: "fail" },
      observedAt: new Date(Date.now() - 2 * 3600_000),
    });
    expect(recorded).toEqual({ status: "unhealthy" });
    const latest = (await runs()).at(-1)!;
    expect(latest.status).toBe("unhealthy");
    const metadata = latest.result.metadata as { connected: boolean; transport?: unknown };
    // The probe completed (the job reported), so this is not a transport failure.
    expect(metadata.connected).toBe(true);
    expect(metadata.transport).toBeUndefined();
  });

  it("a missed call records an unhealthy run stamped at the DEADLINE, not at sweep time", async () => {
    const deadline = new Date(Date.now() - 3600_000);
    const recorded = await recorder.recordMissedRun({ slice, deadline, message: "No call arrived." });
    expect(recorded).toEqual({ status: "unhealthy" });
    const missed = (await runs()).find((run) => (run.result.metadata as { pushMissed?: boolean }).pushMissed);
    expect(missed?.timestamp.getTime()).toBe(deadline.getTime());
    expect(missed?.status).toBe("unhealthy");
    expect(missed?.result.message).toBe("No call arrived.");
  });

  it("a system in maintenance records no missed run", async () => {
    const before = (await runs()).length;
    inMaintenance = true;
    expect(await recorder.recordMissedRun({ slice, deadline: new Date(), message: "x" })).toBeUndefined();
    inMaintenance = false;
    expect((await runs()).length).toBe(before);
  });

  it("lists the slices of an assignment, and reports paused as inactive", async () => {
    expect(await recorder.listSlices({ configurationId: CONFIG_ID, systemId: SYSTEM_ID })).toEqual([
      { slice, environmentName: null, config: {} },
    ]);
    expect((await recorder.getSliceState({ slice })).kind).toBe("active");

    await testDb.pool.query("UPDATE health_check_configurations SET paused = true WHERE id = $1", [CONFIG_ID]);
    expect(await recorder.getSliceState({ slice })).toMatchObject({ kind: "inactive", reason: "paused" });
    const before = (await runs()).length;
    expect(
      await recorder.recordObservedRun({ slice, observation: { status: "ok" }, observedAt: new Date() }),
    ).toBeUndefined();
    expect(await recorder.recordMissedRun({ slice, deadline: new Date(), message: "x" })).toBeUndefined();
    expect((await runs()).length).toBe(before);
    await testDb.pool.query("UPDATE health_check_configurations SET paused = false WHERE id = $1", [CONFIG_ID]);
  });

  it("an environment that is not one of the assignment's slices, or a removed assignment, is unassigned", async () => {
    expect(await recorder.getSliceState({ slice: { ...slice, environmentId: "prod" } })).toEqual({ kind: "unassigned" });
    await testDb.pool.query("DELETE FROM system_health_checks WHERE configuration_id = $1", [CONFIG_ID]);
    expect(await recorder.getSliceState({ slice })).toEqual({ kind: "unassigned" });
    expect(await recorder.listSlices({ configurationId: CONFIG_ID, systemId: SYSTEM_ID })).toBeUndefined();
  });

  it("records under a key ONCE: a retry or a recovered crash creates no second run", async () => {
    await testDb.pool.query(
      "INSERT INTO system_health_checks (system_id, configuration_id, environment_ids) VALUES ($1, $2, '[]'::jsonb) ON CONFLICT DO NOTHING",
      [SYSTEM_ID, CONFIG_ID],
    );
    const before = (await runs()).length;
    const at = new Date(Date.now() - 1000);
    const first = await recorder.recordObservedRun({ slice, observation: { status: "ok" }, observedAt: at, idempotencyKey: "push-ping:k1" });
    const retry = await recorder.recordObservedRun({ slice, observation: { status: "ok" }, observedAt: new Date(), idempotencyKey: "push-ping:k1" });
    expect(first?.duplicate).toBeUndefined();
    expect(retry).toMatchObject({ duplicate: true });

    const deadline = new Date(Date.now() - 5000);
    const miss = () => recorder.recordMissedRun({ slice, deadline, message: "gone", idempotencyKey: "push-miss:k2" });
    const [a, b] = await Promise.all([miss(), miss()]);
    // Two racing recorders: exactly one wins, the other reports a duplicate.
    expect([a?.duplicate, b?.duplicate].filter(Boolean)).toHaveLength(1);
    expect((await runs()).length).toBe(before + 2);
  });

  it("labels a push run's source Push", async () => {
    const rows = await testDb.pool.query("SELECT DISTINCT source_label FROM health_check_runs");
    expect(rows.rows).toEqual([{ source_label: "Push" }]);
  });

  it("stores a push check's interval from its schedule, not what the caller sent", async () => {
    const service = new HealthCheckService(testDb.db, registriesRef.strategies, registriesRef.collectors);
    const created = await service.createConfiguration({
      name: "Weekly",
      strategyId: "healthcheck-pushstub.push",
      intervalSeconds: 60,
      config: {},
    });
    expect(created.intervalSeconds).toBe(86_400);
    const updated = await service.updateConfiguration(created.id, { config: { timeout: 30_000 }, intervalSeconds: 5 });
    expect(updated?.intervalSeconds).toBe(86_400);
  });
});
