import { withEmptyStatusTables } from "./empty-status-tables";
import { describe, expect, it, mock } from "bun:test";
import {
  createMockDb,
  createMockLogger,
  createMockQueueManager,
  createMockSignalService,
  createWorkerRegistrar,
} from "@checkstack/test-utils-backend";
import type { HealthCheckRegistry } from "@checkstack/healthcheck-backend-api";
import { createStubHealthCheckCache } from "./cache-test-stub";
import { PUSH_SATELLITE_MESSAGE, assertNoSatellitesForPush } from "./push-guards";
import { observationStrategy } from "./push-observation";
import { setupHealthCheckWorker, type HealthCheckJobPayload } from "./queue-executor";
import { HealthCheckService } from "./service";

const pushStrategy = { capabilities: { execution: "push" as const } };
const pullStrategy = { capabilities: {} };

describe("assertNoSatellitesForPush", () => {
  it("rejects a satellite list on a push check with a clear message", () => {
    expect(() =>
      assertNoSatellitesForPush({ strategy: pushStrategy, satelliteIds: ["sat-1"] }),
    ).toThrow(PUSH_SATELLITE_MESSAGE);
    expect(PUSH_SATELLITE_MESSAGE).toContain("cannot run on satellites");
  });

  it("accepts a push check with no satellites", () => {
    for (const satelliteIds of [undefined, null, []]) {
      expect(() => assertNoSatellitesForPush({ strategy: pushStrategy, satelliteIds })).not.toThrow();
    }
  });

  it("never affects a pull strategy or an unregistered one", () => {
    expect(() => assertNoSatellitesForPush({ strategy: pullStrategy, satelliteIds: ["sat-1"] })).not.toThrow();
    expect(() => assertNoSatellitesForPush({ strategy: undefined, satelliteIds: ["sat-1"] })).not.toThrow();
  });
});

describe("HealthCheckService satellite assignment of a push check", () => {
  const registry = (strategy: { capabilities: Record<string, unknown> }) =>
    ({
      getStrategy: () => strategy,
      getStrategies: () => [],
      getStrategiesWithMeta: () => [],
    }) as unknown as HealthCheckRegistry;

  /** A db whose transaction hands the callback a tx that finds one configuration row. */
  function dbWithConfiguration() {
    const row = { assignmentDefaults: null, strategyId: "healthcheck-push.push" };
    const tx = {
      select: () => ({
        from: () => ({
          where: () => {
            const result = Promise.resolve([row]);
            return Object.assign(result, { for: () => Promise.resolve([row]) });
          },
        }),
      }),
      insert: () => ({ values: () => ({ onConflictDoUpdate: () => Promise.resolve() }) }),
    };
    return {
      transaction: async (callback: (tx: unknown) => Promise<unknown>) => callback(tx),
    } as unknown as ConstructorParameters<typeof HealthCheckService>[0];
  }

  const collectorRegistry = { getCollector: () => undefined } as unknown as ConstructorParameters<
    typeof HealthCheckService
  >[2];

  it("associateSystem refuses satellites for a push check", async () => {
    const service = new HealthCheckService(
      dbWithConfiguration(),
      registry(pushStrategy),
      collectorRegistry,
    );
    await expect(
      service.associateSystem({
        systemId: "sys-1",
        configurationId: "cfg-1",
        satelliteIds: ["sat-1"],
        includeLocal: false,
      }),
    ).rejects.toThrow(PUSH_SATELLITE_MESSAGE);
  });

  it("associateSystem still accepts satellites for a pull check", async () => {
    const service = new HealthCheckService(
      dbWithConfiguration(),
      registry(pullStrategy),
      collectorRegistry,
    );
    await expect(
      service.associateSystem({
        systemId: "sys-1",
        configurationId: "cfg-1",
        satelliteIds: ["sat-1"],
        includeLocal: false,
      }),
    ).resolves.toEqual({ enabled: true });
  });
});

describe("HealthCheckService turning a check into a push check", () => {
  const collectorRegistry = { getCollector: () => undefined } as unknown as ConstructorParameters<
    typeof HealthCheckService
  >[2];
  const registry = {
    getStrategy: (id: string) => (id === "healthcheck-push.push" ? pushStrategy : pullStrategy),
    getStrategies: () => [],
    getStrategiesWithMeta: () => [],
  } as unknown as HealthCheckRegistry;

  /** A db whose assignment read returns the given satellite lists. */
  const dbWithAssignments = (assignments: Array<string[] | null>) =>
    ({
      select: () => ({
        from: () => ({
          where: () => Promise.resolve(assignments.map((satelliteIds) => ({ satelliteIds }))),
        }),
      }),
    }) as unknown as ConstructorParameters<typeof HealthCheckService>[0];

  it("refuses while a system still has satellites assigned", async () => {
    const service = new HealthCheckService(dbWithAssignments([["sat-1"]]), registry, collectorRegistry);
    await expect(
      service.updateConfigurationDetailed("cfg-1", { strategyId: "healthcheck-push.push" }),
    ).rejects.toThrow(PUSH_SATELLITE_MESSAGE);
  });

  it("refuses satellites in the check's defaults for a push strategy", async () => {
    const service = new HealthCheckService(dbWithAssignments([]), registry, collectorRegistry);
    await expect(
      service.updateConfigurationDetailed("cfg-1", {
        strategyId: "healthcheck-push.push",
        assignmentDefaults: { satelliteIds: ["sat-1"] },
      }),
    ).rejects.toThrow(PUSH_SATELLITE_MESSAGE);
  });
});

describe("observationStrategy", () => {
  it("hands out the client built from the observation and delegates the rest", async () => {
    const base = {
      id: "push",
      label: "Push",
      capabilities: { execution: "push" },
      createClient: async () => {
        throw new Error("probed");
      },
      createObservationClient: (observation: unknown) => ({
        client: { exec: async () => observation },
        close: async () => {},
      }),
    };
    const view = observationStrategy({ strategy: base as never, observation: { status: "ok" } });
    expect(view.id).toBe("push");
    const connected = await view.createClient({ config: {} });
    expect(await (connected.client as { exec: () => Promise<unknown> }).exec()).toEqual({ status: "ok" });
    // The original is untouched.
    await expect(base.createClient()).rejects.toThrow("probed");
  });

  it("refuses a strategy that cannot build an observation client", () => {
    expect(() =>
      observationStrategy({ strategy: { id: "x" } as never, observation: {} }),
    ).toThrow("does not implement createObservationClient");
  });
});

describe("the executor skips a push check", () => {
  it("builds no client, runs nothing and emits nothing, while a pull check is unaffected", async () => {
    const createClient = mock(async () => ({
      client: { exec: async () => ({}) },
      close: async () => {},
    }));
    const strategyOf = (capabilities: Record<string, unknown>) => ({
      id: "s",
      label: "S",
      capabilities,
      config: { schema: {}, parseStoredAssumingV1: async () => ({}) },
      createClient,
    });
    const registryFor = (capabilities: Record<string, unknown>) =>
      ({
        getStrategy: () => strategyOf(capabilities),
        getStrategies: () => [],
        getStrategiesWithMeta: () => [],
      }) as unknown as HealthCheckRegistry;

    const run = async (capabilities: Record<string, unknown>) => {
      const mockDb = createMockDb();
      const logger = createMockLogger();
      const queueManager = createMockQueueManager();
      const signals = createMockSignalService();
      mockDb.select = mock(() => ({
        from: mock(() => ({
          innerJoin: mock(() => ({
            where: mock(() =>
              Promise.resolve([
                {
                  configId: "config-1",
                  configName: "Nightly",
                  strategyId: "healthcheck-push.push",
                  config: {},
                  collectors: [],
                  interval: 30,
                  enabled: true,
                  paused: false,
                  includeLocal: true,
                  satelliteIds: null,
                  environmentIds: null,
                },
              ]),
            ),
          })),
        })),
      })) as unknown as typeof mockDb.select;
      const queue = queueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let handler: ((job: { dueAt?: Date; data: HealthCheckJobPayload }) => Promise<void>) | undefined;
      queue.consume = mock(async ({ consumer }: { consumer: typeof handler }) => {
        handler = consumer;
      }) as unknown as typeof queue.consume;
      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<typeof setupHealthCheckWorker>[0]["db"],
        advisoryLock: {
          tryAcquire: async () => ({ release: async () => {} }),
          withXactLock: <T>({ fn }: { key: string; fn: () => Promise<T> }) => fn(),
        },
        registry: registryFor(capabilities),
        collectorRegistry: { getCollector: () => undefined, getCollectors: () => [] } as never,
        logger,
        registerWorker: createWorkerRegistrar({ pluginId: "healthcheck", queueManager }),
        signalService: signals,
        catalogClient: {
          getSystem: async () => null,
          resolveSystemEnvironments: async () => [],
        } as never,
        getEmitHook: () => undefined,
        cache: createStubHealthCheckCache(),
        slowCheckRuntime: null,
      });
      // The lightweight mock does not model what follows the run.
      await handler?.({ dueAt: new Date(), data: { configId: "config-1", systemId: "system-1", environmentId: null } }).catch(() => {});
      return { logger, signals };
    };

    const push = await run({ execution: "push" });
    expect(createClient).not.toHaveBeenCalled();
    expect(push.signals.getRecordedSignals()).toHaveLength(0);
    expect(push.logger.debug).toHaveBeenCalledWith(expect.stringContaining("is a push check"));

    // A pull strategy proceeds past the same gate (it builds its client).
    await run({});
    expect(createClient).toHaveBeenCalled();
  });
});
