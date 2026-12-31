/**
 * Integration test (real Postgres, in-memory queue double): every write that
 * changes where or how often a check runs updates its recurring jobs and its
 * open problems right away.
 *
 * Gated behind `CHECKSTACK_IT=1`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMockLogger,
  isIntegrationEnabled,
  withTestDb,
  type TestDb,
} from "@checkstack/test-utils-backend";
import * as schema from "./schema";
import { HealthCheckService } from "./service";
import { createHealthCheckMutations } from "./config-mutations";
import { setHealthProblemHandle } from "./problem-reporter";
import { encodeHealthCheckJobId } from "./queue-executor";

const migrationsFolder = resolve(dirname(fileURLToPath(import.meta.url)), "..", "drizzle");
const CONFIG_ID = "00000000-0000-4000-8000-0000000000f1";
const actor = { source: "api" as const, name: "tester" };
const jobOf = (systemId: string, environmentId: string | null) =>
  encodeHealthCheckJobId({ configId: CONFIG_ID, systemId, environmentId });

describe.skipIf(!isIntegrationEnabled())("schedule after a change (real Postgres)", () => {
  let testDb: TestDb<typeof schema>;
  let jobs: Map<string, number>;
  let closed: string[];
  let mutations: ReturnType<typeof createHealthCheckMutations>;
  let service: HealthCheckService;

  const queueManager = {
    getQueue: () => ({
      scheduleRecurring: async ({ options }: { options: { jobId: string; intervalSeconds: number } }) => {
        jobs.set(options.jobId, options.intervalSeconds);
        return options.jobId;
      },
      cancelRecurring: async ({ jobId }: { jobId: string }) => void jobs.delete(jobId),
      listRecurringJobs: async () => [...jobs.keys()],
      getRecurringJobDetails: async ({ jobId }: { jobId: string }) => ({
        intervalSeconds: jobs.get(jobId),
      }),
    }),
  } as never;

  beforeAll(async () => {
    testDb = await withTestDb({ schema, migrationsFolder });
  });
  afterAll(async () => {
    setHealthProblemHandle(undefined);
    await testDb?.dispose();
  });
  beforeEach(async () => {
    jobs = new Map();
    closed = [];
    await testDb.pool.query("DELETE FROM health_check_configurations");
    await testDb.pool.query(
      `INSERT INTO health_check_configurations (id, name, strategy_id, config, interval_seconds)
       VALUES ($1, 'API', 'http', '{}'::jsonb, 60)`,
      [CONFIG_ID],
    );
    const registry = { getStrategy: () => undefined, getStrategiesWithMeta: () => [] } as never;
    const collectorRegistry = { getCollector: () => undefined, getCollectors: () => [] } as never;
    service = new HealthCheckService(testDb.db, registry, collectorRegistry, undefined, undefined, {
      advisoryLock: { withXactLock: ({ fn }: { fn: () => Promise<unknown> }) => fn() },
    } as never);
    mutations = createHealthCheckMutations({
      service,
      database: testDb.db,
      registry,
      collectorRegistry,
      catalogClient: {
        listEnvironments: async () => [
          { id: "prod", name: "Production", metadata: null, systemIds: ["S1", "S2"] },
        ],
      } as never,
      cache: undefined,
      getEmitHook: () => undefined,
      logger: createMockLogger(),
    });
    setHealthProblemHandle({
      listActiveKeys: async () => [
        { configurationId: CONFIG_ID, systemId: "S1", environmentId: "prod" },
      ],
      closeActive: async ({ reason }: { reason: string }) => {
        closed.push(reason);
        return true;
      },
    } as never);
    for (const systemId of ["S1", "S2"]) {
      await mutations.associateSystem({
        assignment: { systemId, configurationId: CONFIG_ID },
        actor,
        queueManager,
        alreadyAssociated: false,
      });
    }
  });

  it("schedules an assigned check per environment of its system", () => {
    expect([...jobs]).toEqual([
      [jobOf("S1", "prod"), 60],
      [jobOf("S2", "prod"), 60],
    ]);
    expect(closed).toEqual([]);
  });

  it("applies a new interval to every assigned system", async () => {
    await mutations.updateConfiguration({
      id: CONFIG_ID,
      body: { intervalSeconds: 300 },
      actor,
      queueManager,
    });
    expect([...jobs.values()]).toEqual([300, 300]);
  });

  it("stops a check that is turned off, and closes its problem", async () => {
    await mutations.associateSystem({
      assignment: { systemId: "S1", configurationId: CONFIG_ID, enabled: false },
      actor,
      queueManager,
      alreadyAssociated: true,
    });
    expect([...jobs.keys()]).toEqual([jobOf("S2", "prod")]);
    expect(closed).toEqual([expect.stringContaining("turned off")]);
  });

  it("closes the problem of an environment its only satellite no longer runs", async () => {
    const runOnSatellite = (satelliteEnvironmentIds: Record<string, string[] | null>) =>
      mutations.associateSystem({
        assignment: {
          systemId: "S1",
          configurationId: CONFIG_ID,
          includeLocal: false,
          satelliteIds: ["sat-1"],
          satelliteEnvironmentIds,
        },
        actor,
        queueManager,
        alreadyAssociated: true,
      });
    await runOnSatellite({ "sat-1": ["prod"] });
    expect(closed).toEqual([]);
    await runOnSatellite({ "sat-1": ["staging"] });
    expect(closed).toEqual([expect.stringContaining("this environment")]);
  });

  it("stops a check that is removed from the system, and closes its problem", async () => {
    await mutations.disassociateSystem({ systemId: "S1", configurationId: CONFIG_ID, actor, queueManager });
    expect([...jobs.keys()]).toEqual([jobOf("S2", "prod")]);
    expect(closed).toEqual([expect.stringContaining("removed")]);
  });

  it("closes the problems of a paused check and keeps its jobs", async () => {
    await mutations.pauseConfiguration({ id: CONFIG_ID, actor });
    expect(jobs.size).toBe(2);
    expect(closed).toEqual([expect.stringContaining("paused")]);
  });

  it("stops the jobs of a deleted check", async () => {
    await mutations.deleteConfiguration({ id: CONFIG_ID, actor, queueManager });
    expect(jobs.size).toBe(0);
  });
});
