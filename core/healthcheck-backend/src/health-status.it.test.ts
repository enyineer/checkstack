/**
 * Real-Postgres test of the path from a run to the status, the change events
 * and the problem: the queue executor, the post-run path and the rollup
 * recompute against real tables. Only the event transport is a stand-in (it
 * compares and sends like the `defineEntity` handle, which has its own tests).
 *
 * Gated on CHECKSTACK_IT.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { SYSTEM_ACTOR, Versioned, secret, type InferClient } from "@checkstack/common";
import {
  SYSTEM_SITUATION_CHANGED,
  catalogResourceTypes,
  type CatalogApi,
  type Environment,
} from "@checkstack/catalog-common";
import type { QueueManager } from "@checkstack/queue-api";
import { deriveEntityTriggerEvents, type EntityHandle } from "@checkstack/automation-backend-api";
import {
  HEALTH_ENTITY_KIND,
  healthCheckHooks,
  type CollectorRegistry,
  type HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  SYSTEM_STATUS_CHANGED,
  healthCheckProblem,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import {
  createMockLogger,
  createMockSignalService,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import { healthEntityTriggers, systemDegradedTrigger } from "./automations";
import { createStubHealthCheckCache } from "./cache-test-stub";
import {
  createEnvironmentDeletedListener,
  createSystemEnvironmentsChangedListener,
} from "./catalog-changes";
import { settleFutureRuns } from "./future-runs";
import { createHealthEntityRead, type HealthEntityState } from "./health-entity";
import { setHealthProblemHandle } from "./problem-reporter";
import {
  persistRunAndReact,
  recomputeSystemRollupHealth,
  setupHealthCheckWorker,
  type HealthRunReaction,
} from "./queue-executor";
import { runRetentionJob } from "./retention-job";
import { reconcileHealthCheckJobs } from "./schedule-reconciler";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { recordSystemEnvironments, trackSystemEnvironments } from "./system-environments";

const CHECK = "00000000-0000-4000-8000-0000000000b1";
const SYSTEM = "shop";
const AT_ONCE: StateThresholds = {
  mode: "consecutive",
  degraded: { minFailureCount: 1 },
  unhealthy: { minFailureCount: 1 },
};
type WorkerProps = Parameters<typeof setupHealthCheckWorker>[0];

describe.skipIf(!isIntegrationEnabled())("from a run to the health status (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let service: HealthCheckService;
  /** What the check's target does. */
  let connect: () => Promise<void> = async () => {};
  let events: Array<{ id: string; from: string | undefined; to: string }> = [];
  /** Whether no change can be sent, or only that of one entity. */
  let sendFails: boolean | { id: string } = false;
  const logger = createMockLogger();
  const cache = createStubHealthCheckCache();
  const signalService = createMockSignalService();
  const advisoryLock: WorkerProps["advisoryLock"] = {
    tryAcquire: async () => ({ release: async () => {} }),
    withXactLock: ({ fn }) => fn(),
  };

  const strategy = {
    id: "it",
    label: "IT",
    connectionIsTheCheck: true,
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z.number().default(30_000),
        password: secret({ id: "password" }).optional(),
      }),
    }),
    createClient: async () => {
      await connect();
      return { client: { exec: async () => ({}) }, close: async () => {} };
    },
  };
  const registry = { getStrategy: () => strategy } as unknown as HealthCheckRegistry;
  const collectorRegistry = { getCollector: () => undefined } as unknown as CollectorRegistry;

  /** Compares with `previous` (else the state before the write) and sends a change. */
  const handle = {
    mutate: async ({
      id,
      apply,
      previous,
    }: {
      id: string;
      apply: () => Promise<HealthEntityState>;
      previous?: () => Promise<HealthEntityState | undefined>;
    }) => {
      const before = (await previous?.()) ?? (await createHealthEntityRead({ service })([id]))[id];
      const next = await apply();
      if (before && before.status !== next.status) {
        if (typeof sendFails === "object" ? sendFails.id === id : sendFails) throw new Error("queue unavailable");
        events.push({ id, from: before.status, to: next.status });
      }
      return next;
    },
  } as unknown as EntityHandle<HealthEntityState>;

  /** The automation triggers the sent changes fire. */
  const firedTriggers = () =>
    events.flatMap(({ id, from, to }) =>
      deriveEntityTriggerEvents({
        pluginId: "healthcheck",
        triggers: healthEntityTriggers,
        changed: {
          kind: HEALTH_ENTITY_KIND,
          id,
          prev: { status: from, healthyChecks: 0, totalChecks: 1 },
          next: { status: to, healthyChecks: 0, totalChecks: 1 },
          delta: { status: to },
          changedFields: ["status"],
          actor: SYSTEM_ACTOR,
          occurredAt: new Date().toISOString(),
        },
      }),
    );

  const deps = () => ({
    db: testDb.db,
    service,
    cache,
    signalService,
    getHealthEntity: () => handle,
    getEmitHook: () => undefined,
    collectorRegistry,
    advisoryLock,
    logger,
  });
  const run = (overrides: Partial<HealthRunReaction> = {}) =>
    persistRunAndReact({
      ...deps(),
      systemId: SYSTEM,
      systemName: "Shop",
      configId: CHECK,
      environmentId: null,
      status: "healthy",
      result: { status: "healthy" },
      sourceLabel: "Local",
      runTimestamp: new Date(),
      ...overrides,
    });
  const recompute = (throwOnFailure = false) =>
    recomputeSystemRollupHealth({ ...deps(), systemId: SYSTEM, throwOnFailure });
  const query = async (text: string, values: unknown[] = []) =>
    (await testDb.pool.query(text, values)).rows;
  const status = async (environmentId?: string | null) =>
    (await service.getSystemHealthStatus(SYSTEM, environmentId)).status;

  async function assign({
    thresholds = AT_ONCE,
    includeLocal = true,
    satelliteIds = null,
    config = {},
  }: {
    thresholds?: StateThresholds;
    includeLocal?: boolean;
    satelliteIds?: string[] | null;
    config?: Record<string, unknown>;
  } = {}) {
    await query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'it', $2, 60)`,
      [CHECK, JSON.stringify(config)],
    );
    await query(
      `INSERT INTO system_health_checks (system_id, configuration_id, state_thresholds, include_local, satellite_ids)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        SYSTEM,
        CHECK,
        JSON.stringify({ version: 1, data: thresholds }),
        includeLocal,
        satelliteIds ? JSON.stringify(satelliteIds) : null,
      ],
    );
  }

  /** The job of one environment, as the queue would hand it to a pod. */
  async function tick({
    environmentId = null,
    environments = [],
    ...overrides
  }: Partial<WorkerProps> & {
    environmentId?: string | null;
    environments?: Array<{ id: string; name: string }>;
  } = {}) {
    let handler: Parameters<WorkerProps["registerWorker"]>[0]["handler"] | undefined;
    await setupHealthCheckWorker({
      ...deps(),
      registry,
      registerWorker: ((worker) => {
        handler = worker.handler as typeof handler;
      }) as WorkerProps["registerWorker"],
      catalogClient: {
        getSystem: async () => ({ id: SYSTEM, name: "Shop", metadata: {} }),
        resolveSystemEnvironments: async () => environments,
      } as unknown as InferClient<typeof CatalogApi>,
      slowCheckRuntime: null,
      ...overrides,
    });
    await handler?.({ data: { configId: CHECK, systemId: SYSTEM, environmentId } } as never);
  }

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder: resolve(import.meta.dir, "../drizzle") });
    service = new HealthCheckService(testDb.db, registry, collectorRegistry);
  });
  afterAll(async () => {
    await testDb?.dispose();
  });
  beforeEach(async () => {
    events = [];
    sendFails = false;
    connect = async () => {};
    await query(
      "TRUNCATE health_check_configurations, health_check_announced_states, health_check_system_environments CASCADE",
    );
  });
  afterEach(() => setHealthProblemHandle(undefined));

  describe("change events", () => {
    it("announces the system's change although the runs were stored before the recompute", async () => {
      await assign();
      await run({ environmentId: "prod" });
      await recompute();
      events = [];

      await run({ environmentId: "prod", status: "unhealthy" });
      await recompute();
      expect(events).toEqual([
        { id: "shop::prod", from: "healthy", to: "unhealthy" },
        { id: "shop", from: "healthy", to: "unhealthy" },
      ]);
      // Told once: neither a repeated recompute nor another failing run repeats it.
      await recompute();
      await run({ environmentId: "prod", status: "unhealthy" });
      expect(events).toHaveLength(2);
    });

    it("sends a change that could not be sent again", async () => {
      await assign();
      await run({ environmentId: "prod" });
      await recompute();
      await run({ environmentId: "prod", status: "unhealthy" });
      events = [];
      sendFails = true;
      await expect(recompute(true)).rejects.toThrow("queue unavailable");
      sendFails = false;
      await recompute(true);
      expect(events).toEqual([{ id: "shop", from: "healthy", to: "unhealthy" }]);
    });

    it("tells that a system whose only failing check was paused is no longer down", async () => {
      await assign();
      await run({ status: "unhealthy" });
      await recompute();
      events = [];
      await query("UPDATE health_check_configurations SET paused = true");
      await recompute();
      expect(events).toEqual([{ id: "shop", from: "unhealthy", to: "unknown" }]);
    });

    it("pausing the only check of a healthy system starts no outage automation", async () => {
      await assign();
      await run();
      await recompute();
      events = [];
      await query("UPDATE health_check_configurations SET paused = true");
      await recompute();
      expect(events).toEqual([{ id: "shop", from: "healthy", to: "unknown" }]);
      expect(firedTriggers()).toEqual(["healthcheck.system_health_changed"]);

      // Down at its first run after the resume: that is an outage.
      events = [];
      await query("UPDATE health_check_configurations SET paused = false");
      await run({ status: "unhealthy" });
      expect(firedTriggers()).toEqual([
        "healthcheck.system_degraded",
        "healthcheck.system_health_changed",
      ]);
    });
  });

  describe("which runs speak for the status", () => {
    it("a stored run from the future does not hide a new failure", async () => {
      await assign();
      await query(
        `INSERT INTO health_check_runs (id, configuration_id, system_id, status, timestamp)
         SELECT gen_random_uuid(), $1, $2, 'healthy', now() + (n || ' minutes')::interval
         FROM generate_series(10, 120, 10) AS n`,
        [CHECK, SYSTEM],
      );
      await run({ status: "unhealthy" });
      expect(await status()).toBe("unhealthy");
      const rows = await query("SELECT status, timestamp FROM health_check_runs ORDER BY timestamp DESC");
      expect(rows[0].status).toBe("unhealthy");
      expect(rows).toHaveLength(13);
      // The same for a run that a satellite reports.
      await query("UPDATE health_check_runs SET timestamp = timestamp + interval '1 hour'");
      await service.insertSatelliteRun({
        configId: CHECK,
        systemId: SYSTEM,
        environmentId: null,
        status: "healthy",
        result: {},
        sourceId: "sat-1",
        sourceLabel: "Berlin",
        // Reported a few seconds after it ran, as satellites do.
        executedAt: new Date(Date.now() - 5000),
      });
      expect((await query("SELECT source_id FROM health_check_runs ORDER BY timestamp DESC"))[0].source_id).toBe("sat-1");
    });

    it("places runs from the future before the new one, however late in the transaction", async () => {
      await assign();
      await query(
        `INSERT INTO health_check_runs (id, configuration_id, system_id, status, timestamp)
         VALUES (gen_random_uuid(), $1, $2, 'healthy', now() + interval '1 hour')`,
        [CHECK, SYSTEM],
      );
      const key = { configurationId: CHECK, systemId: SYSTEM, environmentId: null };
      await testDb.db.transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        // A busy pod: the default timestamp is the start of the transaction.
        await Bun.sleep(30);
        await settleFutureRuns({ db: tx, ...key, newRunAt: undefined });
        await tx.insert(schema.healthCheckRuns).values({ ...key, status: "unhealthy" });
      });
      const rows = await query("SELECT status FROM health_check_runs ORDER BY timestamp DESC");
      expect(rows.map((row) => row.status)).toEqual(["unhealthy", "healthy"]);
    });

    it("an environment the system has left no longer counts", async () => {
      await assign();
      await run({ environmentId: "old", status: "unhealthy" });
      await run({ environmentId: "prod" });
      // Never read from the catalog: nothing may be filtered out.
      expect(await status()).toBe("unhealthy");
      await recordSystemEnvironments({ db: testDb.db, systemId: SYSTEM, known: undefined, environmentIds: ["prod"] });
      expect(await status()).toBe("healthy");
      expect((await service.getSystemHealthOverview(SYSTEM)).checks[0]?.status).toBe("healthy");
    });

    describe("the schedule reconcile follows the catalog", () => {
      const env = (id: string, systemIds: string[]) =>
        ({ id, name: id, systemIds }) as unknown as Environment;
      let environments: Environment[] = [];
      let catalogFails = false;
      let changed: string[] = [];
      const jobs = new Map<string, number>();
      const queue = {
        listRecurringJobs: async () => [...jobs.keys()],
        getRecurringJobDetails: async ({ jobId }: { jobId: string }) => ({
          intervalSeconds: jobs.get(jobId),
        }),
        scheduleRecurring: async ({
          options,
        }: {
          options: { jobId: string; intervalSeconds: number };
        }) => {
          jobs.set(options.jobId, options.intervalSeconds);
          return options.jobId;
        },
        cancelRecurring: async ({ jobId }: { jobId: string }) => {
          jobs.delete(jobId);
        },
      };
      const catalogClient = () =>
        trackSystemEnvironments({
          client: {
            listEnvironments: async () => {
              if (catalogFails) throw new Error("catalog down");
              return environments;
            },
          } as unknown as InferClient<typeof CatalogApi>,
          db: testDb.db,
          logger,
          onChanged: async (systemId) => {
            changed.push(systemId);
            await recomputeSystemRollupHealth({ ...deps(), systemId, throwOnFailure: true });
          },
        });
      const reconcile = ({ systemIds }: { systemIds?: readonly string[] } = {}) =>
        reconcileHealthCheckJobs({
          db: testDb.db,
          queueManager: { getQueue: () => queue } as unknown as QueueManager,
          catalogClient: catalogClient(),
          logger,
          registry,
          ...(systemIds ? { systemIds } : {}),
        });
      const listenerDeps = { reconcile, invalidateSystem: async () => {} };
      const remembered = async () =>
        Object.fromEntries(
          (
            await query(
              "SELECT system_id, environment_ids FROM health_check_system_environments",
            )
          ).map((row) => [row.system_id, row.environment_ids]),
        );

      const leftProd = { id: `${SYSTEM}::prod`, from: "unhealthy", to: "unknown" };
      /**
       * Whether a `for:` wait of the degraded trigger still holds: one is armed
       * for the system and one for the environment, each read by its own id.
       */
      const waitHolds = async () => {
        const ids = [SYSTEM, `${SYSTEM}::prod`];
        const states = await createHealthEntityRead({ service })(ids);
        return Object.fromEntries(
          ids.map((id) => {
            const state = states[id];
            return [id, state ? systemDegradedTrigger.stillHolds?.({ state, payload: {} as never }) : false];
          }),
        );
      };

      /** The check fails in prod (and passes in staging when it runs there). */
      async function failingInProd({ selection }: { selection: string[] | null }) {
        await assign();
        await query("UPDATE system_health_checks SET environment_ids = $1", [
          selection ? JSON.stringify(selection) : null,
        ]);
        environments = [env("prod", [SYSTEM]), env("staging", [SYSTEM, "without-check"])];
        await reconcile();
        if (!selection) await run({ environmentId: "staging" });
        await run({ environmentId: "prod", status: "unhealthy" });
        await recompute();
        expect(await status()).toBe("unhealthy");
        events = [];
        changed = [];
      }

      beforeEach(() => {
        catalogFails = false;
        changed = [];
        jobs.clear();
      });

      it.each<{ selection: string[] | null; to: "unknown" | "healthy" }>([
        { selection: ["prod"], to: "unknown" },
        { selection: null, to: "healthy" },
      ])("a system that left prod is $to when its checks run in $selection", async ({ selection, to }) => {
        await failingInProd({ selection });
        environments = [env("prod", []), env("staging", [SYSTEM])];
        await createSystemEnvironmentsChangedListener(listenerDeps)({
          resourceType: catalogResourceTypes.system,
          ids: [SYSTEM],
          changedFields: ["environments"],
        });
        expect(await status()).toBe(to);
        expect(await waitHolds()).toEqual({ [SYSTEM]: false, [`${SYSTEM}::prod`]: false });
        expect(events).toEqual([leftProd, { id: SYSTEM, from: "unhealthy", to }]);
        await reconcile();
        expect(changed).toEqual([SYSTEM]);
        // Told once.
        await recompute(true);
        expect(events).toHaveLength(2);
      });

      it("back in the environment, its last result counts and is told again", async () => {
        await failingInProd({ selection: null });
        const inBoth = environments;
        environments = [env("staging", [SYSTEM])];
        await reconcile();
        events = [];
        environments = inBoth;
        await reconcile();
        expect(await waitHolds()).toEqual({ [SYSTEM]: true, [`${SYSTEM}::prod`]: true });
        await run({ environmentId: "prod", status: "unhealthy" });
        expect(events).toContainEqual({ id: `${SYSTEM}::prod`, from: "unknown", to: "unhealthy" });
      });

      it("an environment change that could not be sent is sent by the retry", async () => {
        await failingInProd({ selection: null });
        await query("UPDATE health_check_system_environments SET environment_ids = $1", [
          JSON.stringify(["staging"]),
        ]);
        sendFails = true;
        await expect(recompute(true)).rejects.toThrow("queue unavailable");
        expect(events).toEqual([]);
        sendFails = false;
        await recompute(true);
        expect(events).toEqual([leftProd, { id: SYSTEM, from: "unhealthy", to: "healthy" }]);
      });

      it("open pages follow the system although the environment's change could not be sent", async () => {
        await failingInProd({ selection: null });
        await query("UPDATE health_check_system_environments SET environment_ids = $1", [
          JSON.stringify(["staging"]),
        ]);
        signalService.clearRecordedSignals();
        const told = () => signalService.getRecordedSignals().map(({ signal }) => signal.id);
        sendFails = { id: leftProd.id };
        await expect(recompute(true)).rejects.toThrow("queue unavailable");
        expect(events).toEqual([{ id: SYSTEM, from: "unhealthy", to: "healthy" }]);
        expect(told()).toEqual([SYSTEM_STATUS_CHANGED.id, SYSTEM_SITUATION_CHANGED.id]);
        sendFails = false;
        await recompute(true);
        expect(events).toEqual([{ id: SYSTEM, from: "unhealthy", to: "healthy" }, leftProd]);
        expect(told()).toHaveLength(2);
      });

      it("a deleted environment no longer counts, also as the only one of the system", async () => {
        await failingInProd({ selection: null });
        const deleted = createEnvironmentDeletedListener(listenerDeps);
        environments = [env("staging", [SYSTEM])];
        await deleted({ resourceType: catalogResourceTypes.environment, ids: ["prod"] });
        expect(await status()).toBe("healthy");
        expect(events).toEqual([leftProd, { id: SYSTEM, from: "unhealthy", to: "healthy" }]);
        expect(await waitHolds()).toEqual({ [SYSTEM]: false, [`${SYSTEM}::prod`]: false });
        environments = [];
        await deleted({ resourceType: catalogResourceTypes.environment, ids: ["staging"] });
        expect(await remembered()).toEqual({ [SYSTEM]: [] });
        expect(changed).toEqual([SYSTEM, SYSTEM]);
      });

      it("the periodic reconcile notices what no event told", async () => {
        await failingInProd({ selection: null });
        environments = [env("staging", [SYSTEM])];
        await reconcile();
        expect(events).toEqual([leftProd, { id: SYSTEM, from: "unhealthy", to: "healthy" }]);
      });

      it("a failed or a partial read records nothing", async () => {
        await failingInProd({ selection: null });
        environments = [];
        catalogFails = true;
        await expect(reconcile()).rejects.toThrow("catalog down");
        catalogFails = false;
        await catalogClient().listEnvironments({ query: "sta" });
        await catalogClient().listEnvironments({ limit: 1 });
        expect(await remembered()).toEqual({ [SYSTEM]: ["prod", "staging"] });
        expect(await status()).toBe("unhealthy");
        expect(changed).toEqual([]);
        expect(await waitHolds()).toEqual({ [SYSTEM]: true, [`${SYSTEM}::prod`]: true });
        // Nor does it end when the environments are not known at all.
        await query("TRUNCATE health_check_system_environments");
        await recompute(true);
        expect(await waitHolds()).toEqual({ [SYSTEM]: true, [`${SYSTEM}::prod`]: true });
        expect(events).toEqual([]);
      });

      it("an answer that was overtaken by a later one does not replace it", async () => {
        const record = (known: string[] | undefined, environmentIds: string[]) =>
          recordSystemEnvironments({ db: testDb.db, systemId: SYSTEM, known, environmentIds });
        expect(await record(undefined, ["prod", "staging"])).toBe(true);
        expect(await record(["prod", "staging"], ["staging"])).toBe(true);
        expect(await record(["prod", "staging"], ["prod"])).toBe(false);
        expect(await record(undefined, ["prod"])).toBe(false);
        expect(await remembered()).toEqual({ [SYSTEM]: ["staging"] });
      });
    });

    it("the overview counts as many failures in a row as the status does", async () => {
      await assign({
        thresholds: {
          mode: "consecutive",
          degraded: { minFailureCount: 28 },
          unhealthy: { minFailureCount: 30 },
        },
      });
      for (let i = 0; i < 30; i++) await run({ status: "unhealthy" });
      expect(await status()).toBe("unhealthy");
      const [check] = (await service.getSystemHealthOverview(SYSTEM)).checks;
      expect(check?.status).toBe("unhealthy");
      expect(check?.recentRuns).toHaveLength(25);
    });

    it("the overview knows the last success of each source by itself", async () => {
      await assign({ satelliteIds: ["sat-1"] });
      await run();
      await run({ status: "unhealthy", sourceId: "sat-1", sourceLabel: "Berlin" });
      const [check] = (await service.getSystemHealthOverview(SYSTEM)).checks;
      const lastSuccess = (source: string | null) =>
        check?.perEnvironment.find(({ sourceId }) => sourceId === source)?.lastSuccessfulRunAt;
      expect(lastSuccess(null)).toBeInstanceOf(Date);
      expect(check?.perEnvironment).toHaveLength(2);
      expect(lastSuccess("sat-1")).toBeUndefined();
    });

    it("a satellite's run is summarized under that satellite, and saved whatever it contains", async () => {
      await assign();
      await run();
      await run({
        sourceId: "sat-1",
        sourceLabel: "Berlin",
        result: { status: "healthy", message: "nul \u0000 and half \uD83D" },
      });
      expect(
        await query("SELECT source_id, healthy_count FROM health_check_aggregates ORDER BY source_id NULLS FIRST"),
      ).toEqual([
        { source_id: null, healthy_count: 1 },
        { source_id: "sat-1", healthy_count: 1 },
      ]);
      const [row] = await query("SELECT status, result->>'message' AS message FROM health_check_runs WHERE source_id = 'sat-1'");
      expect(row.status).toBe("healthy");
      expect(row.message).toMatch(/^nul .*and half /);
      expect(row.message).not.toContain("\u0000");
    });

    it("the overview sees one failing environment among many, and agrees with the status", async () => {
      await assign();
      await run({ environmentId: "env-0", status: "unhealthy" });
      for (let i = 1; i < 40; i++) await run({ environmentId: `env-${i}` });
      expect(await status()).toBe("unhealthy");
      const [check] = (await service.getSystemHealthOverview(SYSTEM)).checks;
      expect(check?.status).toBe("unhealthy");
      expect(check?.recentRuns.length).toBeLessThanOrEqual(25);
    });

    it("a check that needs more than 100 failures in a row can go down", async () => {
      await assign({
        thresholds: {
          mode: "consecutive",
          degraded: { minFailureCount: 120 },
          unhealthy: { minFailureCount: 150 },
        },
      });
      await query(
        `INSERT INTO health_check_runs (id, configuration_id, system_id, status, timestamp)
         SELECT gen_random_uuid(), $1, $2, 'unhealthy', now() - (n || ' seconds')::interval
         FROM generate_series(1, 149) AS n`,
        [CHECK, SYSTEM],
      );
      expect(await status()).toBe("degraded");
      await run({ status: "unhealthy" });
      expect(await status()).toBe("unhealthy");
    });

    it("refuses thresholds that can never be reached, but keeps stored ones working", async () => {
      const impossible: StateThresholds = {
        mode: "window",
        windowSize: 5,
        degraded: { minFailureCount: 2 },
        unhealthy: { minFailureCount: 9 },
      };
      await assign();
      const write = () =>
        service.associateSystem({ systemId: SYSTEM, configurationId: CHECK, stateThresholds: impossible });
      await expect(write()).rejects.toThrow("can never be reached");
      await query("UPDATE system_health_checks SET state_thresholds = $1", [
        JSON.stringify({ version: 1, data: impossible }),
      ]);
      // Sent back unchanged with another edit, and judged by what can be reached.
      await write();
      for (let i = 0; i < 5; i++) await run({ status: "unhealthy" });
      expect(await status()).toBe("unhealthy");
    });

    it("counts the runs of each satellite in its own summary", async () => {
      await assign();
      for (const sourceId of ["sat-1", "sat-2"]) {
        await service.insertSatelliteRun({
          configId: CHECK,
          systemId: SYSTEM,
          environmentId: null,
          status: sourceId === "sat-1" ? "healthy" : "unhealthy",
          result: { message: "nul \u0000 and half \uD83D" },
          sourceId,
          sourceLabel: sourceId,
          executedAt: new Date(),
        });
      }
      expect(
        await query("SELECT source_id, healthy_count, unhealthy_count FROM health_check_aggregates ORDER BY 1"),
      ).toEqual([
        { source_id: "sat-1", healthy_count: 1, unhealthy_count: 0 },
        { source_id: "sat-2", healthy_count: 0, unhealthy_count: 1 },
      ]);
    });
  });

  describe("the executor", () => {
    it("records a failure for the environment it belongs to, with a message the database accepts", async () => {
      await assign();
      connect = async () => {
        throw new Error("greeting \u0000 refused");
      };
      const emitted: unknown[] = [];
      await tick({
        environmentId: "prod",
        environments: [{ id: "prod", name: "Production" }],
        getEmitHook: () => async ({ hook, payload }) => {
          if (hook.id === healthCheckHooks.checkFailed.id) emitted.push(payload);
        },
      });
      // What a "health check failed" automation starts from.
      expect(emitted).toEqual([
        expect.objectContaining({ systemId: SYSTEM, configurationId: CHECK, status: "unhealthy", environmentId: "prod" }),
      ]);
      const rows = await query("SELECT status, environment_id, result->>'message' AS message FROM health_check_runs");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ status: "unhealthy", environment_id: "prod" });
      expect(events).toContainEqual({ id: "shop::prod", from: expect.anything(), to: "unhealthy" });
    });

    it("reports a failure even when the run could not be prepared", async () => {
      const reports: Array<{ key: unknown; condition: string }> = [];
      setHealthProblemHandle({
        report: async (report: { key: unknown; condition: string }) => {
          reports.push(report);
        },
        findActive: async () => undefined,
        findActiveEvidence: async () => null,
        correctWording: async () => 0,
      } as never);
      await assign({ config: { timeout: "soon" } });
      await tick({ environmentId: "prod", environments: [{ id: "prod", name: "Production" }] });
      expect(await query("SELECT status, environment_id FROM health_check_runs")).toEqual([
        { status: "unhealthy", environment_id: "prod" },
      ]);
      expect(reports).toEqual([
        expect.objectContaining({
          condition: "bad",
          key: { configurationId: CHECK, systemId: SYSTEM, environmentId: "prod" },
        }),
      ]);
      expect(await query("SELECT to_status, environment_id FROM health_check_state_transitions")).toEqual([
        { to_status: "unhealthy", environment_id: "prod" },
      ]);
    });

    describe("a catalog that does not answer while a run is reported", () => {
      const down = () => Promise.reject(new Error("catalog unavailable"));
      const catalogDown = {
        getSystem: down,
        resolveSystemEnvironments: down,
      } as unknown as InferClient<typeof CatalogApi>;
      const PROD = { environmentId: "prod", environments: [{ id: "prod", name: "Production" }] };

      function problems() {
        const harness = createInMemoryProblems({ kind: healthCheckProblem, notify: async () => {} });
        setHealthProblemHandle(harness.handle);
        return { title: () => harness.snapshots()[0]?.title };
      }

      const UNNAMED = "API failing on Unknown system (Unknown environment)";
      const NAMED = "API failing on Shop (Production)";

      it("a local run uses neutral words, and the next run names them", async () => {
        const { title } = problems();
        await assign();
        connect = async () => {
          throw new Error("refused");
        };
        await tick({ ...PROD, catalogClient: catalogDown });
        expect(title()).toBe(UNNAMED);
        await tick(PROD);
        expect(title()).toBe(NAMED);
        // And keeps them while the catalog is away again.
        await tick({ ...PROD, catalogClient: catalogDown });
        expect(title()).toBe(NAMED);
      });

      it("a run that could not be prepared does the same", async () => {
        const { title } = problems();
        await assign({ config: { timeout: "soon" } });
        await tick({ ...PROD, catalogClient: catalogDown });
        expect(title()).toBe(UNNAMED);
        await tick(PROD);
        expect(title()).toBe(NAMED);
      });
    });

    describe("a database problem while a finished check is recorded", () => {
      const PROD = { environmentId: "prod", environments: [{ id: "prod", name: "Production" }] };
      const stored = () => query("SELECT status, environment_id, result->>'message' AS message FROM health_check_runs");
      let restore = () => {};
      afterEach(() => restore());

      /** Fail the status reads with these numbers, counted from the next one. */
      function failStatusReads(...failing: number[]) {
        const real = HealthCheckService.prototype.getSystemHealthStatus;
        let reads = 0;
        HealthCheckService.prototype.getSystemHealthStatus = function (...args) {
          reads += 1;
          if (failing.includes(reads)) throw new Error("Connection terminated unexpectedly");
          return real.apply(this, args);
        };
        restore = () => {
          HealthCheckService.prototype.getSystemHealthStatus = real;
        };
      }

      it("before the run is stored: the same healthy run is stored a moment later", async () => {
        await assign();
        await run({ environmentId: "prod" });
        events = [];
        failStatusReads(1);
        await tick(PROD);
        expect((await stored()).map(({ status }) => status)).toEqual(["healthy", "healthy"]);
        expect(events).toEqual([]);
      });

      it("after the run is stored: it stays the only run of this check", async () => {
        await assign();
        await run({ environmentId: "prod", status: "unhealthy" });
        events = [];
        // The baseline, then the read after the insert.
        failStatusReads(2);
        await tick(PROD);
        expect((await stored()).map(({ status }) => status).toSorted()).toEqual(["healthy", "unhealthy"]);
        expect(events).toEqual([{ id: "shop::prod", from: "unhealthy", to: "healthy" }]);
        expect(await query("SELECT to_status FROM health_check_state_transitions ORDER BY transitioned_at")).toEqual([
          { to_status: "unhealthy" },
          { to_status: "healthy" },
        ]);
      });

      it("that does not end: no failed run is made up, and the next run tells the change", async () => {
        await assign();
        await run({ environmentId: "prod", status: "unhealthy" });
        events = [];
        failStatusReads(2, 3, 4);
        await tick(PROD);
        restore();
        expect((await stored()).map(({ status }) => status).toSorted()).toEqual(["healthy", "unhealthy"]);
        expect(events).toEqual([]);
        await tick(PROD);
        expect(events).toEqual([{ id: "shop::prod", from: "unhealthy", to: "healthy" }]);

        // Not even the first read works: the job fails, and nothing is stored.
        failStatusReads(1, 2, 3);
        await expect(tick(PROD)).rejects.toThrow("Connection terminated");
        expect(await stored()).toHaveLength(3);
      });

      it("before the check is known: nothing is said about its target", async () => {
        await assign();
        const down = new Proxy(testDb.db, {
          get: (target, key) => {
            if (key === "select") throw new Error("too many clients");
            return Reflect.get(target, key);
          },
        });
        await expect(tick({ ...PROD, db: down })).rejects.toThrow("too many clients");
        expect(await stored()).toEqual([]);
      });

      it("a result whose details cannot be saved keeps its verdict", async () => {
        await assign();
        await query("ALTER TABLE health_check_runs ADD CONSTRAINT small CHECK (result ? 'message' AND result->>'message' LIKE 'The details%')");
        try {
          await tick(PROD);
          expect(await stored()).toEqual([
            { status: "healthy", environment_id: "prod", message: "The details of this run could not be saved." },
          ]);
        } finally {
          await query("ALTER TABLE health_check_runs DROP CONSTRAINT small");
        }
      });
    });

    it("a secret store that never answers fails the run at its timeout", async () => {
      await assign({ config: { timeout: 100, password: "${{ secrets.DB }}" } });
      const never = () => new Promise<never>(() => {});
      const silent = new Proxy({}, { get: (_, key) => (key === "then" ? undefined : never) });
      const started = Date.now();
      await tick({
        environmentId: "prod",
        environments: [{ id: "prod", name: "Production" }],
        secretResolver: silent as WorkerProps["secretResolver"],
        internalSecrets: silent as WorkerProps["internalSecrets"],
      });
      expect(Date.now() - started).toBeLessThan(5000);
      const [row] = await query("SELECT status, environment_id, result::text AS result FROM health_check_runs");
      expect(row).toMatchObject({ status: "unhealthy", environment_id: "prod" });
      expect(row.result).toContain("timeout");
    });

    it("a satellite-only check whose satellites are gone stops being healthy", async () => {
      await assign({ includeLocal: false, satelliteIds: ["sat-1"] });
      await run({ sourceId: "sat-1", sourceLabel: "Berlin" });
      expect(await status()).toBe("healthy");
      await tick({ getOnlineSatelliteIds: async () => [] });
      expect(await status()).not.toBe("healthy");
      expect(
        await query("SELECT source_id, source_label FROM health_check_runs ORDER BY timestamp DESC LIMIT 1"),
      ).toEqual([{ source_id: "sat-1", source_label: "Berlin" }]);
    });
  });

  it("removing the last check removes what was remembered about the system", async () => {
    await assign();
    await run();
    await recompute();
    await service.removeAllSystemAssociations(SYSTEM);
    await runRetentionJob({ db: testDb.db, logger });
    expect(await query("SELECT entity_id FROM health_check_announced_states")).toEqual([]);
  });
});
