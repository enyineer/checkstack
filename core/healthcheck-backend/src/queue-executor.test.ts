import { withEmptyStatusTables } from "./empty-status-tables";
import { z } from "zod";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, it, expect, beforeEach } from "bun:test";
import {
  setupHealthCheckWorker,
  scheduleHealthCheck,
  recomputeSystemRollupHealth,
  type HealthCheckJobPayload,
} from "./queue-executor";
import { createStubHealthCheckCache } from "./cache-test-stub";
import { setHealthProblemHandle } from "./problem-reporter";
import { SuspectLane } from "./suspect-lane";
import { createHeavyLanes, type SlowCheckRuntime } from "./slow-check-config";

const passthroughCache = createStubHealthCheckCache();

/** The result contract of the test collectors, whose results differ per test. */
const plainContract = defineCollectorResult({
  schema: z.object({ code: z.number().optional() }),
  assertable: { code: { label: "code", symptom: "had an unexpected value", kind: "number" } },
});

// Pass-through advisory lock: these tests don't exercise cross-pod
// serialization, so run the critical section directly.
const mockAdvisoryLock: Parameters<
  typeof setupHealthCheckWorker
>[0]["advisoryLock"] = {
  tryAcquire: async () => ({ release: async () => {} }),
  withXactLock: <T>({ fn }: { key: string; fn: () => Promise<T> }): Promise<T> =>
    fn(),
};
import {
  createMockLogger,
  createMockQueueManager,
  createMockDb,
  createMockSignalService, createWorkerRegistrar } from "@checkstack/test-utils-backend";
import { Versioned, defineCollectorResult, migrationChain, configString } from "@checkstack/common";
import {
  type HealthCheckRegistry,
  VersionedAggregated,
  aggregatedCounter,
} from "@checkstack/healthcheck-backend-api";
import { mock } from "bun:test";
import { healthResultString } from "@checkstack/healthcheck-common";

// Helper to create mock health check registry with createClient pattern
const createMockRegistry = (): HealthCheckRegistry => ({
  getStrategy: mock((id: string) => ({
    id,
    label: "Mock Strategy",
    category: "other" as const,
    connectionIsTheCheck: true,
    example: "a page",
    description: "Mock",
    config: new Versioned({
      version: 1,
      schema: z.object({ timeout: z.number().default(30_000) }),
    }),
    result: new Versioned({
      version: 1,
      schema: z.object({}),
    }),
    aggregatedResult: new VersionedAggregated({
      version: 1,
      fields: { count: aggregatedCounter({}) },
    }),
    createClient: mock(async () => ({
      client: {
        exec: mock(async () => ({})),
      },
      close: async () => mock(() => {})(),
    })),
    resultContract: plainContract,
    mergeResult: mock(() => ({})),
  })),
  getStrategies: mock(() => []),
  getStrategiesWithMeta: mock(() => []),
});

// Helper to create mock collector registry
const createMockCollectorRegistry = () => ({
  getCollector: mock(() => undefined),
  getCollectors: mock(() => []),
});

// Helper to create mock catalog client for notification delegation
const createMockCatalogClient = () => ({
  // Other methods not used in queue-executor
  getEntities: mock(async () => ({ systems: [], groups: [] })),
  listSystems: mock(async () => ({ systems: [] })),
  getSystem: mock(async () => null),
  listGroups: mock(async () => []),
  createSystem: mock(async () => ({})),
  updateSystem: mock(async () => ({})),
  deleteSystem: mock(async () => ({ success: true })),
  createGroup: mock(async () => ({})),
  updateGroup: mock(async () => ({})),
  deleteGroup: mock(async () => ({ success: true })),
  addSystemToGroup: mock(async () => ({ success: true })),
  removeSystemFromGroup: mock(async () => ({ success: true })),
  listViews: mock(async () => []),
  createView: mock(async () => ({})),
});

describe("Queue-Based Health Check Executor", () => {
  describe("scheduleHealthCheck", () => {
    it("should enqueue a health check with delay and deterministic jobId", async () => {
      const mockQueueManager = createMockQueueManager();
      const mockLogger = createMockLogger();

      const payload: HealthCheckJobPayload = {
        configId: "config-1",
        systemId: "system-1",
        environmentId: null,
      };

      await scheduleHealthCheck({
        queueManager: mockQueueManager,
        payload,
        intervalSeconds: 60,
        logger: mockLogger,
      });

      // Verify queue was created with correct name
      const queue = mockQueueManager.getQueue("health-checks");
      expect(queue).toBeDefined();
    });

    it("should use deterministic job IDs", async () => {
      const mockQueueManager = createMockQueueManager();
      const mockLogger = createMockLogger();

      const payload: HealthCheckJobPayload = {
        configId: "config-1",
        systemId: "system-1",
        environmentId: null,
      };

      const result = await scheduleHealthCheck({
        queueManager: mockQueueManager,
        payload,
        intervalSeconds: 60,
        logger: mockLogger,
      });

      // The result should be a job ID
      expect(result).toBeDefined();
      expect(typeof result).toBe("string");
    });
  });

  describe("setupHealthCheckWorker", () => {
    it("should subscribe to the health-checks queue in work-queue mode", async () => {
      const mockDb = createMockDb();
      const mockRegistry = createMockRegistry();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: mockRegistry,
        collectorRegistry:
          createMockCollectorRegistry() as unknown as Parameters<
            typeof setupHealthCheckWorker
          >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: createMockSignalService(),
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("Health Check Worker subscribed"),
      );
    });
  });

  // NOTE: `bootstrapHealthChecks` was removed in the per-environment-jobs
  // migration. Boot-time scheduling is now owned by `reconcileHealthCheckJobs`
  // (schedule-reconciler.ts), which converges the desired per-env recurring
  // job set from the durable tables + catalog membership; see
  // schedule-reconciler.test.ts for its coverage.

  describe("executeHealthCheckJob - paused behavior", () => {
    it("should skip execution when configuration is paused", async () => {
      const mockDb = createMockDb();
      const mockRegistry = createMockRegistry();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();
      const mockSignalService = createMockSignalService();

      // Mock the database to return a paused configuration
      let selectCallCount = 0;
      (mockDb.select as any) = mock(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // First call: fetch configuration (return paused config)
          return {
            from: mock(() => ({
              innerJoin: mock(() => ({
                where: mock(() =>
                  Promise.resolve([
                    {
                      configId: "config-1",
                      configName: "Test Check",
                      strategyId: "test-strategy",
                      config: {},
                      collectors: [],
                      interval: 30,
                      enabled: true,
                      paused: true, // Configuration is paused
                    },
                  ]),
                ),
              })),
            })),
          };
        }
        // Default
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() => Promise.resolve([])),
            })),
          })),
        };
      });

      // Setup worker and get handler
      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: mockRegistry,
        collectorRegistry:
          createMockCollectorRegistry() as unknown as Parameters<
            typeof setupHealthCheckWorker
          >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: mockSignalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      // Execute a paused health check
      if (capturedHandler) {
        await capturedHandler({
          dueAt: new Date(),
          data: { configId: "config-1", systemId: "system-1", environmentId: null },
        });
      }

      // Verify execution was skipped with appropriate log
      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("is paused, skipping execution"),
      );

      // Verify no signal was broadcast (since execution was skipped)
      expect(mockSignalService.getRecordedSignals()).toHaveLength(0);
    });
  });

  describe("executeHealthCheckJob - satellite-only checks with no online satellite", () => {
    /**
     * Builds a worker whose one configuration is satellite-ONLY (includeLocal
     * false, satellites assigned) and captures the queue handler.
     */
    const setupSatelliteOnlyWorker = async (opts: {
      getOnlineSatelliteIds?: () => Promise<string[]>;
      /** Override the assignment shape to model a configuration change. */
      configRow?: Partial<{
        includeLocal: boolean;
        satelliteIds: string[] | null;
        paused: boolean;
        strategyId: string;
      }>;
      /** Records every problem report the run makes. */
      onReport?: (input: unknown) => void;
      /** Replaces the registry (e.g. one that has no strategies). */
      registry?: HealthCheckRegistry;
    }) => {
      const mockDb = createMockDb();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockSignalService = createMockSignalService();
      const mockCatalogClient = createMockCatalogClient();

      // The shared mock has no `selectDistinct`; the rollup read uses it.
      (mockDb as any).selectDistinct = mock(() => ({
        from: mock(() => ({
          where: mock(() => Promise.resolve([])),
        })),
      }));

      (mockDb.select as any) = mock(() => ({
        from: mock(() => ({
          innerJoin: mock(() => ({
            where: mock(() =>
              Promise.resolve([
                {
                  configId: "config-1",
                  configName: "Satellite check",
                  strategyId: "test-strategy",
                  config: {},
                  collectors: [],
                  interval: 30,
                  enabled: true,
                  // The shape this branch exists for: executed by satellites,
                  // never by the core. Overridable so a test can model an
                  // assignment change.
                  paused: false,
                  includeLocal: false,
                  satelliteIds: ["sat-1", "sat-2"],
                  environmentIds: null,
                  ...opts.configRow,
                },
              ]),
            ),
          })),
          where: mock(() => Promise.resolve([])),
        })),
      }));

      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      setHealthProblemHandle({
        report: async (input) => {
          opts.onReport?.(input);
          return { problemId: null, href: null, state: null };
        },
        findActive: async () => null,
        findActiveMany: async () => new Map(),
      findActiveEvidence: async () => null,
      correctWording: async () => 0,
      dedupeKeyOf: () => "k",
        listActiveKeys: async () => [],
        closeActive: async () => false,
        deleteForSubject: async () => 0,
      });

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: opts.registry ?? createMockRegistry(),
        collectorRegistry:
          createMockCollectorRegistry() as unknown as Parameters<
            typeof setupHealthCheckWorker
          >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: mockSignalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
        ...(opts.getOnlineSatelliteIds
          ? { getOnlineSatelliteIds: opts.getOnlineSatelliteIds }
          : {}),
      });

      return { capturedHandler, mockLogger, mockSignalService };
    };

    const run = async (
      handler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined,
    ) => {
      await handler?.({
        dueAt: new Date(),
        data: {
          configId: "config-1",
          systemId: "system-1",
          environmentId: null,
        },
      });
    };

    it("stays silent while at least one assigned satellite is online", async () => {
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => ["sat-2"],
      });

      await run(capturedHandler);

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("satellite-only, skipping local execution"),
      );
      expect(mockLogger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
    });

    it("warns and records a run when NO assigned satellite is online", async () => {
      // The regression this guards: the core used to return silently here, so a
      // check whose satellites were all down kept displaying its last known
      // status forever - a dead probe reading exactly like a passing one.
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => [],
      });

      // `persistRunAndReact` needs the full insert/aggregate/entity chain, which
      // this file's mock database does not provide - so the call throws HERE and
      // not in production, where it is the same function every successful run
      // goes through. That is a mock limit, not the behavior under test: what
      // this pins is that the executor took the RECORD path instead of the
      // silent one. What gets recorded is pinned separately and purely by
      // `buildUnobservableRun` in `satellite-liveness.test.ts`.
      await run(capturedHandler).catch(() => {});

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
      // It must NOT take the silent path.
      expect(mockLogger.debug).not.toHaveBeenCalledWith(
        expect.stringContaining("satellite-only, skipping local execution"),
      );
    });

    it("stays silent when satellite liveness cannot be resolved", async () => {
      // A transient failure to reach the satellite service must never mark every
      // satellite-only check in the fleet degraded at once.
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => {
          throw new Error("satellite service unreachable");
        },
      });

      await run(capturedHandler);

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("satellite-only, skipping local execution"),
      );
      expect(mockLogger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
    });

    it("records an unhealthy run, not silence, when the stored strategy is not registered", async () => {
      // The regression this guards: a check whose strategy id resolves to
      // nothing (uninstalled plugin, or a typo such as `healthcheck-tcp` for
      // `healthcheck-tcp.tcp`) used to log and return, so the system stayed
      // `unknown` forever. A probe that cannot run is a transport failure.
      const emptyRegistry = {
        ...createMockRegistry(),
        getStrategy: mock(() => undefined),
      } as unknown as HealthCheckRegistry;
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        registry: emptyRegistry,
        configRow: { includeLocal: true, satelliteIds: null, strategyId: "healthcheck-tcp" },
      });

      // Same mock limit as the satellite case: `persistRunAndReact` needs the
      // full insert chain, so it throws HERE. What is pinned is that the
      // executor took the RECORD path; the recorded values are pinned by
      // `missing-strategy.test.ts`.
      await run(capturedHandler).catch(() => {});

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("recording an unhealthy run"),
      );
    });

    it("stays silent when no liveness resolver is wired at all", async () => {
      // Pre-existing behavior for a deployment without the resolver: the core
      // says nothing and lets the satellites report.
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({});

      await run(capturedHandler);

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("satellite-only, skipping local execution"),
      );
    });

    /**
     * An operator CHANGING an assignment must never look like a failure. These
     * are the cases that have historically been got wrong: the platform reacts
     * to a deliberate configuration change as though the check had broken.
     */
    it("records nothing when the satellites are removed from the assignment", async () => {
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        // No satellite is online at all - but the assignment no longer names
        // any, so this check is simply not satellite-only anymore.
        getOnlineSatelliteIds: async () => [],
        configRow: { satelliteIds: [] },
      });

      await run(capturedHandler).catch(() => {});

      expect(mockLogger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
    });

    it("records nothing when local execution is turned back on", async () => {
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => [],
        configRow: { includeLocal: true },
      });

      await run(capturedHandler).catch(() => {});

      expect(mockLogger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
    });

    it("a PAUSED satellite-only check records nothing, even with every satellite offline", async () => {
      // Paused is checked BEFORE the satellite branch, so a paused check is
      // quiet on purpose and must not manufacture a degraded run.
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => [],
        configRow: { paused: true },
      });

      await run(capturedHandler).catch(() => {});

      expect(mockLogger.debug).toHaveBeenCalledWith(
        expect.stringContaining("is paused, skipping execution"),
      );
      expect(mockLogger.warn).not.toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
    });

    it("does NOT report a problem for the unobservable run", async () => {
      // One offline satellite degrades EVERY check assigned to it in the same
      // tick, and healthy -> degraded is an escalation, so notifying per check
      // turns a single root cause into one alert per check. The satellite's own
      // connectivity subscription reports the cause once. The RUN is still
      // recorded - only the per-check alert is withheld.
      const reported: unknown[] = [];
      const { capturedHandler, mockLogger } = await setupSatelliteOnlyWorker({
        getOnlineSatelliteIds: async () => [],
        onReport: (input) => reported.push(input),
      });

      await run(capturedHandler).catch(() => {});

      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining("no online satellite"),
      );
      expect(reported).toHaveLength(0);
      setHealthProblemHandle(undefined);
    });
  });

  describe("executeHealthCheckJob - collector run-context", () => {
    it("passes curated run-context to the collector (name is worded neutrally when configName is null)", async () => {
      const mockDb = createMockDb();
      const mockRegistry = createMockRegistry();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();
      const mockSignalService = createMockSignalService();

      // Catalog resolves the system name + free-form metadata.
      (mockCatalogClient.getSystem as any) = mock(async () => ({
        id: "system-1",
        name: "web-01",
        metadata: { baseUrl: "https://web-01.example.com" },
      }));

      // configName is null -> run-context check.name must fall back to id.
      let selectCallCount = 0;
      (mockDb.select as any) = mock(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: mock(() => ({
              innerJoin: mock(() => ({
                where: mock(() =>
                  Promise.resolve([
                    {
                      configId: "config-1",
                      configName: null,
                      strategyId: "test-strategy",
                      config: { timeout: 5000 },
                      collectors: [
                        { id: "col-1", collectorId: "test-collector", config: {} },
                      ],
                      interval: 45,
                      enabled: true,
                      paused: false,
                      includeLocal: true,
                      satelliteIds: [],
                    },
                  ]),
                ),
              })),
            })),
          };
        }
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() => Promise.resolve([])),
            })),
          })),
        };
      });

      // Capture the run-context the collector receives.
      let capturedRunContext: unknown;
      const collectorExecute = mock(
        async (params: { runContext?: unknown }) => {
          capturedRunContext = params.runContext;
          return { result: {} };
        },
      );
      const mockCollectorRegistry = {
        getCollector: mock(() => ({
          collector: {
            id: "test-collector",
            execute: collectorExecute,
            config: new Versioned({ version: 1, schema: z.object({}) }),
            resultContract: plainContract,
            mergeResult: mock(() => ({})),
          },
        })),
        getCollectors: mock(() => []),
      };

      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: mockRegistry,
        collectorRegistry: mockCollectorRegistry as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: mockSignalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      if (capturedHandler) {
        // The collector runs early in the execution sequence; downstream
        // aggregation/persistence touches DB surfaces the lightweight mock
        // doesn't model, so tolerate a later throw — the run-context we
        // assert on is captured synchronously at collector-execute time.
        await capturedHandler({
          dueAt: new Date(),
          data: { configId: "config-1", systemId: "system-1", environmentId: null },
        }).catch(() => {});
      }

      expect(collectorExecute).toHaveBeenCalled();
      expect(capturedRunContext).toEqual({
        check: { id: "config-1", name: "Unknown check", intervalSeconds: 45 },
        system: {
          id: "system-1",
          name: "web-01",
          metadata: { baseUrl: "https://web-01.example.com" },
        },
      });
    });

    it("migrates a stored v1 strategy + collector config on the execution path", async () => {
      const mockDb = createMockDb();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();
      const mockSignalService = createMockSignalService();

      // A strategy whose config migrates v1 -> v2 by STRIPPING a moved field
      // (`endpoint`), mirroring the real health-check reshapers. The stored
      // config is genuinely v1 (carries `endpoint`); the executor must run the
      // migration before handing the config to createClient.
      let capturedStrategyConfig: unknown;
      const strategyMigratingRegistry: HealthCheckRegistry = {
        getStrategy: mock(() => ({
          id: "migrating-strategy",
          label: "Migrating",
          category: "other" as const,
          connectionIsTheCheck: true,
          example: "a page",
          config: new Versioned({
            version: 2,
            schema: z.object({ timeout: z.number() }),
            // Declared stored shapes: a genuine v1 blob carries `endpoint`;
            // an already-v2 blob passes through untouched (idempotent).
            migrations: migrationChain<
              { endpoint: unknown; timeout?: unknown } | { timeout: number }
            >().step({
              fromVersion: 1,
              toVersion: 2,
              description: "strip endpoint",
              migrate: (data) => {
                if ("endpoint" in data) {
                  const timeout = data.timeout;
                  return { timeout: typeof timeout === "number" ? timeout : 0 };
                }
                return data;
              },
            }),
          }),
          result: new Versioned({ version: 1, schema: z.object({}) }),
          aggregatedResult: new VersionedAggregated({
            version: 1,
            fields: { count: aggregatedCounter({}) },
          }),
          createClient: mock(async ({ config }: { config: unknown }) => {
            capturedStrategyConfig = config;
            return {
              client: { exec: mock(async () => ({})) },
              close: async () => mock(() => {})(),
            };
          }),
          resultContract: plainContract,
          mergeResult: mock(() => ({})),
        })),
        getStrategies: mock(() => []),
        getStrategiesWithMeta: mock(() => []),
      };

      // A collector whose config migrates v1 -> v2 by renaming `cmd` -> `value`.
      let capturedCollectorConfig: unknown;
      const collectorExecute = mock(async (params: { config?: unknown }) => {
        capturedCollectorConfig = params.config;
        return { result: {} };
      });
      const migratingCollectorRegistry = {
        getCollector: mock(() => ({
          collector: {
            id: "migrating-collector",
            execute: collectorExecute,
            config: new Versioned({
              version: 2,
              schema: z.object({ value: z.string() }),
              migrations: migrationChain<
                { cmd: unknown; value?: undefined } | { value: string }
              >().step({
                fromVersion: 1,
                toVersion: 2,
                description: "rename cmd -> value",
                migrate: (data) => {
                  if ("cmd" in data && data.value === undefined) {
                    const cmd = data.cmd;
                    return { value: typeof cmd === "string" ? cmd : "" };
                  }
                  return data;
                },
              }),
            }),
            result: new Versioned({ version: 1, schema: z.object({}) }),
            resultContract: plainContract,
            mergeResult: mock(() => ({})),
          },
        })),
        getCollectors: mock(() => []),
      };

      let selectCallCount = 0;
      (mockDb.select as any) = mock(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: mock(() => ({
              innerJoin: mock(() => ({
                where: mock(() =>
                  Promise.resolve([
                    {
                      configId: "config-1",
                      configName: "v1 config",
                      strategyId: "migrating-strategy",
                      // Stored RAW + genuinely v1 (carries the moved field).
                      config: { endpoint: "tcp://old", timeout: 1234 },
                      collectors: [
                        {
                          id: "col-1",
                          collectorId: "migrating-collector",
                          config: { cmd: "legacy-value" },
                        },
                      ],
                      interval: 30,
                      enabled: true,
                      paused: false,
                      includeLocal: true,
                      satelliteIds: [],
                    },
                  ]),
                ),
              })),
            })),
          };
        }
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() => Promise.resolve([])),
            })),
          })),
        };
      });

      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: strategyMigratingRegistry,
        collectorRegistry: migratingCollectorRegistry as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: mockSignalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      if (capturedHandler) {
        await capturedHandler({
          dueAt: new Date(),
          data: { configId: "config-1", systemId: "system-1", environmentId: null },
        }).catch(() => {});
      }

      // Strategy config reached createClient MIGRATED (endpoint stripped,
      // timeout preserved) and VALIDATED against the v2 schema.
      expect(capturedStrategyConfig).toEqual({ timeout: 1234 });
      // Collector config reached execute MIGRATED (cmd renamed to value).
      expect(collectorExecute).toHaveBeenCalled();
      expect(capturedCollectorConfig).toEqual({ value: "legacy-value" });
    });
  });

  describe("executeHealthCheckJob - per-environment jobs (single env per job)", () => {
    /**
     * Drive ONE job for a single (config, system, environment) slice, capturing
     * the run-context handed to the collector. Under the per-environment-jobs
     * model each recurring job runs EXACTLY ONE environment (its
     * `payload.environmentId`); the executor validates that env against the
     * CURRENT effective set (from the assignment `environmentIds` + catalog
     * membership) and SKIPS the tick when the slice is stale. So the captured
     * run list is either one run (the payload's env) or empty (skipped).
     */
    async function runSingleEnv({
      payloadEnvironmentId,
      environmentIds,
      membership,
      collectorConfig = {},
      collectorConfigSchema = z.object({}),
      failCatalogResolution = false,
      systemMetadata = {},
    }: {
      /** The env this job runs (`null` = an env-less job). */
      payloadEnvironmentId: string | null;
      /** The assignment's stored `environmentIds` selector. */
      environmentIds: string[] | null;
      membership: Array<{
        id: string;
        name: string;
        metadata: Record<string, unknown> | null;
      }>;
      /** Stored (pre-render) collector config for the single collector. */
      collectorConfig?: Record<string, unknown>;
      /** Schema used to detect `x-templatable` fields for the render pass. */
      collectorConfigSchema?: z.ZodType<unknown>;
      /** When true, the catalog membership read REJECTS (fail-open path). */
      failCatalogResolution?: boolean;
      /** The system's free-form catalog metadata (`{{ system.metadata.* }}`). */
      systemMetadata?: Record<string, unknown>;
    }): Promise<{
      /** Run-context captured for the single run (empty when skipped). */
      runs: Array<{ environment?: unknown; system?: unknown; config?: unknown }>;
      /** Payloads broadcast on `healthcheck.run.completed`, in order. */
      runCompletedPayloads: Array<Record<string, unknown>>;
    }> {
      const mockDb = createMockDb();
      const mockRegistry = createMockRegistry();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();
      const mockSignalService = createMockSignalService();

      (mockCatalogClient.getSystem as any) = mock(async () => ({
        id: "system-1",
        name: "web-01",
        metadata: systemMetadata,
      }));
      (mockCatalogClient as any).resolveSystemEnvironments = mock(async () => {
        if (failCatalogResolution) throw new Error("catalog unavailable");
        return membership.map((m) => ({
          ...m,
          description: null,
          systemIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        }));
      });

      // The default full select chain (from().where(), groupBy, orderBy, ...)
      // so the durable persist path (aggregate read + rollup) resolves instead
      // of throwing on an unmodelled query shape - which is what lets the run
      // reach the `HEALTH_CHECK_RUN_COMPLETED` broadcast.
      const defaultSelect = mockDb.select;
      let selectCallCount = 0;
      (mockDb.select as any) = mock((...args: unknown[]) => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: mock(() => ({
              innerJoin: mock(() => ({
                where: mock(() =>
                  Promise.resolve([
                    {
                      configId: "config-1",
                      configName: "Check",
                      strategyId: "test-strategy",
                      config: { timeout: 5000 },
                      collectors: [
                        {
                          id: "col-1",
                          collectorId: "test-collector",
                          config: collectorConfig,
                        },
                      ],
                      interval: 45,
                      enabled: true,
                      paused: false,
                      includeLocal: true,
                      satelliteIds: [],
                      environmentIds,
                    },
                  ]),
                ),
              })),
            })),
          };
        }
        return (defaultSelect as (...a: unknown[]) => unknown)(...args);
      });

      const captured: Array<{ environment?: unknown; config?: unknown }> = [];
      const collectorExecute = mock(
        async (params: {
          runContext?: { environment?: unknown };
          config?: unknown;
        }) => {
          captured.push({
            environment: params.runContext?.environment,
            config: params.config,
          });
          return { result: {} };
        },
      );
      const mockCollectorRegistry = {
        getCollector: mock(() => ({
          collector: {
            id: "test-collector",
            execute: collectorExecute,
            config: new Versioned({
              version: 1,
              schema: collectorConfigSchema,
            }),
            resultContract: plainContract,
            mergeResult: mock(() => ({})),
          },
        })),
        getCollectors: mock(() => []),
      };

      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: mockRegistry,
        collectorRegistry: mockCollectorRegistry as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService: mockSignalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      if (capturedHandler) {
        // Downstream persistence touches DB surfaces the lightweight mock
        // doesn't fully model; tolerate a later throw - run-contexts are
        // captured synchronously at collector-execute time.
        await capturedHandler({
          dueAt: new Date(),
          data: {
            configId: "config-1",
            systemId: "system-1",
            environmentId: payloadEnvironmentId,
          },
        }).catch(() => {});
      }

      const runCompletedPayloads = mockSignalService
        .getRecordedSignalsById("healthcheck.run.completed")
        .map((r) => z.record(z.string(), z.unknown()).parse(r.payload));

      return { runs: captured, runCompletedPayloads };
    }

    it("runs the payload's environment with that env in run-context", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: "prod",
        environmentIds: null,
        membership: [
          { id: "prod", name: "Production", metadata: { baseUrl: "p" } },
          { id: "staging", name: "Staging", metadata: { baseUrl: "s" } },
        ],
      });

      expect(captured).toHaveLength(1);
      expect(captured[0]?.environment).toEqual({
        id: "prod",
        name: "Production",
        fields: { baseUrl: "p" },
      });
    });

    it("broadcasts the environment on run.completed for an env-scoped run", async () => {
      const { runCompletedPayloads } = await runSingleEnv({
        payloadEnvironmentId: "staging",
        environmentIds: null,
        membership: [
          { id: "prod", name: "Production", metadata: { baseUrl: "p" } },
          { id: "staging", name: "Staging", metadata: { baseUrl: "s" } },
        ],
      });

      expect(runCompletedPayloads).toHaveLength(1);
      // Ids only: every signed-in browser receives the broadcast.
      expect(runCompletedPayloads[0]).toEqual({
        systemId: "system-1",
        configurationId: "config-1",
        environmentId: "staging",
      });
    });

    it("omits the environment on run.completed for an env-less run", async () => {
      const { runCompletedPayloads } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: [],
        membership: [{ id: "prod", name: "Production", metadata: {} }],
      });

      expect(runCompletedPayloads).toHaveLength(1);
      // Zod optionals are omitted when unset, so env-less runs are unchanged.
      expect(runCompletedPayloads[0]?.environmentId).toBeUndefined();
    });

    it("renders x-templatable config fields against the payload environment", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: "prod",
        environmentIds: null,
        membership: [
          {
            id: "prod",
            name: "Production",
            metadata: { baseUrl: "https://prod.example.com" },
          },
          {
            id: "staging",
            name: "Staging",
            metadata: { baseUrl: "https://staging.example.com" },
          },
        ],
        collectorConfig: { url: "{{ environment.baseUrl }}/healthz" },
        collectorConfigSchema: z.object({
          url: configString({ "x-templatable": true }),
        }),
      });

      expect(captured).toHaveLength(1);
      // The run renders against ITS env (prod), not staging (per-env render).
      expect((captured[0]?.config as { url: string }).url).toBe(
        "https://prod.example.com/healthz",
      );
    });

    it("renders environment.* to empty string for an env-less run (render-empty, §11.6)", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: [],
        membership: [
          { id: "prod", name: "Production", metadata: { baseUrl: "x" } },
        ],
        collectorConfig: { url: "{{ environment.baseUrl }}/healthz" },
        collectorConfigSchema: z.object({
          url: configString({ "x-templatable": true }),
        }),
      });

      expect(captured).toHaveLength(1);
      expect(captured[0]?.environment).toBeUndefined();
      // Missing path renders empty (strict: false) - the HTTP collector's
      // post-render .url() check turns this into a clear config error.
      expect((captured[0]?.config as { url: string }).url).toBe("/healthz");
    });

    it("renders {{ system.metadata.<key> }} from the system's catalog custom fields", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: [],
        membership: [{ id: "prod", name: "Production", metadata: {} }],
        systemMetadata: { baseUrl: "https://sys.example.com" },
        collectorConfig: { url: "{{ system.metadata.baseUrl }}/healthz" },
        collectorConfigSchema: z.object({
          url: configString({ "x-templatable": true }),
        }),
      });

      expect(captured).toHaveLength(1);
      expect((captured[0]?.config as { url: string }).url).toBe(
        "https://sys.example.com/healthz",
      );
    });

    it("namespaces metadata under .metadata so a custom field cannot shadow system.name", async () => {
      // A metadata key literally named `name` must NOT override the structural
      // `{{ system.name }}`; it is only reachable at `{{ system.metadata.name }}`.
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: [],
        membership: [{ id: "prod", name: "Production", metadata: {} }],
        systemMetadata: { name: "shadow-attempt" },
        collectorConfig: {
          structural: "{{ system.name }}",
          custom: "{{ system.metadata.name }}",
        },
        collectorConfigSchema: z.object({
          structural: configString({ "x-templatable": true }),
          custom: configString({ "x-templatable": true }),
        }),
      });

      expect(captured).toHaveLength(1);
      const config = captured[0]?.config as {
        structural: string;
        custom: string;
      };
      expect(config.structural).toBe("web-01");
      expect(config.custom).toBe("shadow-attempt");
    });

    it("runs the explicit-subset environment the payload targets", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: "staging",
        environmentIds: ["staging"],
        membership: [
          { id: "prod", name: "Production", metadata: {} },
          { id: "staging", name: "Staging", metadata: {} },
        ],
      });

      expect(captured).toHaveLength(1);
      expect((captured[0]?.environment as { id: string }).id).toBe("staging");
    });

    it("runs env-less when the system has no environments (null selector, empty membership)", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: null,
        membership: [],
      });

      expect(captured).toHaveLength(1);
      expect(captured[0]?.environment).toBeUndefined();
    });

    it("does not run env-less when every selected environment is gone", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: ["gone"],
        membership: [],
      });
      expect(captured).toHaveLength(0);
    });

    it("skips a stale env-less job once the system has environments", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: null,
        environmentIds: null,
        membership: [
          { id: "prod", name: "Production", metadata: {} },
          { id: "staging", name: "Staging", metadata: {} },
        ],
      });

      // The env-less slice is stale (the system now has effective envs); the
      // reconciler owns converging to per-env jobs, so this tick is skipped.
      expect(captured).toHaveLength(0);
    });

    it("skips a job whose environment is no longer effective", async () => {
      const { runs: captured } = await runSingleEnv({
        payloadEnvironmentId: "prod",
        environmentIds: ["staging"],
        membership: [
          { id: "prod", name: "Production", metadata: {} },
          { id: "staging", name: "Staging", metadata: {} },
        ],
      });

      // `prod` is no longer in the effective subset ({staging}); skip the tick
      // and let the reconciler cancel this orphaned job.
      expect(captured).toHaveLength(0);
    });

    /**
     * Fail-open OBSERVABILITY (P3 review item 2). When the catalog
     * `resolveSystemEnvironments` read fails, an env-SCOPED job keeps running
     * its own env with degraded (empty) fields rather than skipping, and MUST
     * emit a counter-style signal (not just a `logger.warn`) so durable catalog
     * misconfig / outage is observable.
     */
    it("runs a degraded env-scoped probe and broadcasts ENVIRONMENT_RESOLUTION_FAILED when the catalog read fails", async () => {
      const mockSignalService = createMockSignalService();
      const { runs: captured, runCompletedPayloads } = await runSingleEnvWithSignals(
        {
          payloadEnvironmentId: "prod",
          environmentIds: null,
          membership: [],
          failCatalogResolution: true,
          signalService: mockSignalService,
        },
      );

      // Degraded to exactly one env-scoped run keeping its env id (empty fields).
      expect(captured).toHaveLength(1);
      expect(captured[0]?.environment).toEqual({
        id: "prod",
        name: "Unknown environment",
        fields: {},
      });
      expect(runCompletedPayloads).toHaveLength(1);

      const resolutionFailed = mockSignalService.getRecordedSignalsById(
        "healthcheck.environment.resolution_failed",
      );
      expect(resolutionFailed).toHaveLength(1);
      expect(
        (resolutionFailed[0]?.payload as { systemId?: string }).systemId,
      ).toBe("system-1");
    });

    /**
     * Same driver as `runSingleEnv` but with a caller-supplied signal service,
     * so the resolution-failed test can assert on the recorded signals.
     */
    async function runSingleEnvWithSignals({
      payloadEnvironmentId,
      environmentIds,
      membership,
      failCatalogResolution = false,
      signalService,
    }: {
      payloadEnvironmentId: string | null;
      environmentIds: string[] | null;
      membership: Array<{
        id: string;
        name: string;
        metadata: Record<string, unknown> | null;
      }>;
      failCatalogResolution?: boolean;
      signalService: ReturnType<typeof createMockSignalService>;
    }): Promise<{
      runs: Array<{ environment?: unknown; config?: unknown }>;
      runCompletedPayloads: Array<Record<string, unknown>>;
    }> {
      const mockDb = createMockDb();
      const mockRegistry = createMockRegistry();
      const mockLogger = createMockLogger();
      const mockQueueManager = createMockQueueManager();
      const mockCatalogClient = createMockCatalogClient();

      (mockCatalogClient.getSystem as any) = mock(async () => ({
        id: "system-1",
        name: "web-01",
      }));
      (mockCatalogClient as any).resolveSystemEnvironments = mock(async () => {
        if (failCatalogResolution) throw new Error("catalog unavailable");
        return membership.map((m) => ({
          ...m,
          description: null,
          systemIds: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        }));
      });

      const defaultSelect = mockDb.select;
      let selectCallCount = 0;
      (mockDb.select as any) = mock((...args: unknown[]) => {
        selectCallCount++;
        if (selectCallCount === 1) {
          return {
            from: mock(() => ({
              innerJoin: mock(() => ({
                where: mock(() =>
                  Promise.resolve([
                    {
                      configId: "config-1",
                      configName: "Check",
                      strategyId: "test-strategy",
                      config: { timeout: 5000 },
                      collectors: [
                        {
                          id: "col-1",
                          collectorId: "test-collector",
                          config: {},
                        },
                      ],
                      interval: 45,
                      enabled: true,
                      paused: false,
                      includeLocal: true,
                      satelliteIds: [],
                      environmentIds,
                    },
                  ]),
                ),
              })),
            })),
          };
        }
        return (defaultSelect as (...a: unknown[]) => unknown)(...args);
      });

      const captured: Array<{ environment?: unknown; config?: unknown }> = [];
      const collectorExecute = mock(
        async (params: {
          runContext?: { environment?: unknown };
          config?: unknown;
        }) => {
          captured.push({
            environment: params.runContext?.environment,
            config: params.config,
          });
          return { result: {} };
        },
      );
      const mockCollectorRegistry = {
        getCollector: mock(() => ({
          collector: {
            id: "test-collector",
            execute: collectorExecute,
            config: new Versioned({ version: 1, schema: z.object({}) }),
            resultContract: plainContract,
            mergeResult: mock(() => ({})),
          },
        })),
        getCollectors: mock(() => []),
      };

      const queue =
        mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
      let capturedHandler:
        | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
        | undefined;
      (queue.consume as any) = mock(
        async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
          capturedHandler = handler;
        },
      );

      await setupHealthCheckWorker({
        db: withEmptyStatusTables(mockDb) as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["db"],
        advisoryLock: mockAdvisoryLock,
        registry: mockRegistry,
        collectorRegistry: mockCollectorRegistry as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["collectorRegistry"],
        logger: mockLogger,
        registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
        signalService,
        catalogClient: mockCatalogClient as unknown as Parameters<
          typeof setupHealthCheckWorker
        >[0]["catalogClient"],
        getEmitHook: () => undefined,
        cache: passthroughCache,
        slowCheckRuntime: null,
      });

      if (capturedHandler) {
        await capturedHandler({
          dueAt: new Date(),
          data: {
            configId: "config-1",
            systemId: "system-1",
            environmentId: payloadEnvironmentId,
          },
        }).catch(() => {});
      }

      const runCompletedPayloads = signalService
        .getRecordedSignalsById("healthcheck.run.completed")
        .map((r) => z.record(z.string(), z.unknown()).parse(r.payload));

      return { runs: captured, runCompletedPayloads };
    }
  });
});

describe("recomputeSystemRollupHealth", () => {
  /**
   * Verifies the pause/resume-driven rollup recompute:
   *  - With no `getHealthEntity` bound, `writeHealthEntity` runs `apply`
   *    directly, so the helper MUST call `service.getSystemHealthStatus` for
   *    the bare `<systemId>` rollup id (no env qualifier).
   *  - A `getSystemHealthStatus` failure must NOT propagate (the RPC must
   *    survive a transient recompute error).
   */
  it("calls service.getSystemHealthStatus(systemId) for the rollup when no entity handle is bound", async () => {
    const getSystemHealthStatus = mock(async () => ({
      status: "healthy" as const,
      evaluatedAt: new Date(),
      checkStatuses: [],
    }));
    const service = { getSystemHealthStatus } as never;

    await recomputeSystemRollupHealth({
      systemId: "sys-1",
      db: createMockDb() as never,
      service,
      getHealthEntity: () => undefined,
      advisoryLock: mockAdvisoryLock,
      logger: createMockLogger(),
    });

    expect(getSystemHealthStatus).toHaveBeenCalledTimes(1);
    expect(getSystemHealthStatus).toHaveBeenCalledWith("sys-1", undefined);
  });

  it("swallows a recompute failure so the pause/resume RPC never throws", async () => {
    const getSystemHealthStatus = mock(async () => {
      throw new Error("db down");
    });
    const service = { getSystemHealthStatus } as never;
    const logger = createMockLogger();

    await expect(
      recomputeSystemRollupHealth({
        systemId: "sys-1",
        db: createMockDb() as never,
        service,
        getHealthEntity: () => undefined,
        advisoryLock: mockAdvisoryLock,
        logger,
      }),
    ).resolves.toBeUndefined();

    // The error is logged for observability.
    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});

describe("executeHealthCheckJob - structured assertion outcomes", () => {
  it("stores _assertions per collector entry and downgrades on failure", async () => {
    const mockDb = createMockDb();
    const mockRegistry = createMockRegistry();
    const mockLogger = createMockLogger();
    const mockQueueManager = createMockQueueManager();
    const mockCatalogClient = createMockCatalogClient();
    const mockSignalService = createMockSignalService();

    (mockCatalogClient.getSystem as any) = mock(async () => ({
      id: "system-1",
      name: "web-01",
    }));

    // One collector entry with two assertions: isTrue passes, equals fails.
    let selectCallCount = 0;
    (mockDb.select as any) = mock(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() =>
                Promise.resolve([
                  {
                    configId: "config-1",
                    configName: "checkout",
                    strategyId: "test-strategy",
                    config: { timeout: 5000 },
                    collectors: [
                      {
                        id: "col-1",
                        collectorId: "test-collector",
                        config: {},
                        assertions: [
                          { field: "ok", operator: "isTrue" },
                          { field: "code", operator: "equals", value: 200 },
                        ],
                      },
                    ],
                    interval: 45,
                    enabled: true,
                    paused: false,
                    includeLocal: true,
                    satelliteIds: [],
                  },
                ]),
              ),
            })),
          })),
        };
      }
      return {
        from: mock(() => ({
          innerJoin: mock(() => ({
            where: mock(() => Promise.resolve([])),
          })),
        })),
      };
    });

    // Capture every insert's values so we can find the stored run.
    const insertedValues: Record<string, unknown>[] = [];
    (mockDb.insert as any) = mock(() => ({
      values: mock((vals: Record<string, unknown>) => {
        insertedValues.push(vals);
        return Object.assign(Promise.resolve(), {
          onConflictDoUpdate: mock(() => Promise.resolve()),
          onConflictDoNothing: mock(() => Promise.resolve()),
          returning: mock(() => Promise.resolve([])),
        });
      }),
    }));

    const mockCollectorRegistry = {
      getCollector: mock(() => ({
        collector: {
          id: "test-collector",
          execute: mock(async () => ({ result: { ok: true, code: 404 } })),
          config: new Versioned({ version: 1, schema: z.object({}) }),
          result: new Versioned({
            version: 1,
            schema: z.object({ ok: z.boolean(), code: z.number() }),
          }),
          resultContract: plainContract,
          mergeResult: mock(() => ({})),
        },
      })),
      getCollectors: mock(() => []),
    };

    const queue =
      mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
    let capturedHandler:
      | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
      | undefined;
    (queue.consume as any) = mock(
      async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
        capturedHandler = handler;
      },
    );

    await setupHealthCheckWorker({
      db: withEmptyStatusTables(mockDb) as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["db"],
      advisoryLock: mockAdvisoryLock,
      registry: mockRegistry,
      collectorRegistry: mockCollectorRegistry as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["collectorRegistry"],
      logger: mockLogger,
      registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
      signalService: mockSignalService,
      catalogClient: mockCatalogClient as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["catalogClient"],
      getEmitHook: () => undefined,
      cache: passthroughCache,
      slowCheckRuntime: null,
    });

    if (capturedHandler) {
      // Downstream aggregation touches DB surfaces the lightweight mock
      // doesn't model; the run insert we assert on happens before that.
      await capturedHandler({
        dueAt: new Date(),
        data: { configId: "config-1", systemId: "system-1", environmentId: null },
      }).catch(() => {});
    }

    const runInsert = insertedValues.find(
      (vals) => "status" in vals && "result" in vals,
    );
    expect(runInsert).toBeDefined();
    // The failed `code equals 200` assertion downgrades the run.
    expect(runInsert?.status).toBe("unhealthy");

    const runResult = runInsert?.result as {
      metadata: {
        collectors: Record<
          string,
          {
            _assertionFailed?: string;
            _assertions?: {
              field: string;
              passed: boolean;
              actual?: string;
            }[];
          }
        >;
      };
    };
    const entry = runResult.metadata.collectors["col-1"];
    expect(entry._assertionFailed).toBe("code should be 200, but was 404");
    expect(entry._assertions?.length).toBe(2);
    expect(entry._assertions?.[0]).toMatchObject({
      field: "ok",
      passed: true,
      actual: "true",
    });
    expect(entry._assertions?.[1]).toMatchObject({
      field: "code",
      passed: false,
      actual: "404",
    });
  });
});

describe("executeHealthCheckJob - slow-check bulkhead wiring", () => {
  function makeRuntime(lane: SuspectLane): SlowCheckRuntime {
    return {
      lane,
      heavyLane: createHeavyLanes({ capacity: 3 }),
      recentRunsLimit: 20,
      classifierParams: {
        consecutiveFailures: 3,
        slowFraction: 0.8,
        recoveryProbeEvery: 5,
      },
      safetyFactor: 1.5,
      absoluteFloorMs: 1000,
    };
  }

  const TIMEOUT = 5000;
  const slowFail = () => ({
    environment_id: null,
    environmentId: null,
    status: "unhealthy" as const,
    latencyMs: TIMEOUT,
    timestamp: new Date(),
  });

  interface RecentRunRow {
    environmentId: string | null;
    status: "healthy" | "unhealthy";
    latencyMs: number | null;
    timestamp: Date;
    /** Set for a run a satellite reported. */
    sourceId?: string;
  }

  /** What the database returns: satellite runs too, unless the query excludes them. */
  const selectRuns = ({ rows, where }: { rows: RecentRunRow[]; where: SQL }) => {
    const query = new PgDialect().sqlToQuery(where);
    // The core's own slice: no source (`sliceCondition`).
    const coreOnly =
      query.sql.includes(`coalesce("health_check_runs"."source_id", '')`) &&
      query.params.includes("");
    return coreOnly ? rows.filter((row) => row.sourceId === undefined) : rows;
  };

  /**
   * Drive ONE env-less job with the slow-check bulkhead enabled and a
   * configurable recent-run history + lane. Captures whether the collector
   * executed and whether a durable run was inserted.
   */
  async function runWithBulkhead({
    recentRuns,
    slowCheckRuntime,
    recentRunsLater = recentRuns,
    afterFirstTick,
    collectorError,
  }: {
    /** What the slice's history is when a deferred run gets its turn. */
    recentRunsLater?: RecentRunRow[];
    /** Runs after the tick; the deferred run it starts is awaited. */
    afterFirstTick?: () => void;
    collectorError?: string;
    recentRuns: RecentRunRow[];
    slowCheckRuntime: SlowCheckRuntime;
  }): Promise<{
    collectorRan: boolean;
    runInserted: boolean;
    ranAfterFirstTick: boolean;
    results: { metadata?: { shortenedTimeoutMs?: number } }[];
  }> {
    const mockDb = createMockDb();
    const mockRegistry = createMockRegistry();
    const mockLogger = createMockLogger();
    const mockQueueManager = createMockQueueManager();
    const mockCatalogClient = createMockCatalogClient();
    const mockSignalService = createMockSignalService();

    (mockCatalogClient.getSystem as any) = mock(async () => ({ id: "system-1", name: "web-01" }));
    (mockCatalogClient as any).resolveSystemEnvironments = mock(async () => []);

    // Select call order: #1 config, #2 fetchRecentRunsForSlice. Everything else
    // falls through to default. (The eager rollup-prev read that used to be #1
    // is now computed lazily only on the catastrophic-failure path.)
    const defaultSelect = mockDb.select;
    let selectCallCount = 0;
    let tick = 1;
    (mockDb.select as any) = mock((...args: unknown[]) => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() =>
                Promise.resolve([
                  {
                    configId: "config-1",
                    configName: "Check",
                    strategyId: "test-strategy",
                    config: { timeout: TIMEOUT },
                    collectors: [
                      { id: "col-1", collectorId: "test-collector", config: {} },
                    ],
                    interval: 45,
                    enabled: true,
                    paused: false,
                    includeLocal: true,
                    satelliteIds: [],
                    environmentIds: null,
                  },
                ]),
              ),
            })),
          })),
        };
      }
      if (selectCallCount === 2) {
        return {
          from: mock(() => ({
            where: mock((where: SQL) => ({
              orderBy: mock(() => ({
                limit: mock(() =>
                  Promise.resolve(
                    selectRuns({ rows: tick === 1 ? recentRuns : recentRunsLater, where }),
                  ),
                ),
              })),
            })),
          })),
        };
      }
      return (defaultSelect as (...a: unknown[]) => unknown)(...args);
    });

    let runInserted = false;
    const results: { metadata?: { shortenedTimeoutMs?: number } }[] = [];
    (mockDb.insert as any) = mock(() => ({
      values: mock((vals: Record<string, unknown>) => {
        if (vals && "status" in vals) {
          runInserted = true;
          results.push(vals.result as (typeof results)[number]);
        }
        return Promise.resolve();
      }),
    }));

    let collectorRan = false;
    const collectorExecute = mock(async () => {
      collectorRan = true;
      return { result: {}, ...(collectorError ? { error: collectorError } : {}) };
    });
    const mockCollectorRegistry = {
      getCollector: mock(() => ({
        collector: {
          id: "test-collector",
          execute: collectorExecute,
          config: new Versioned({ version: 1, schema: z.object({}) }),
          resultContract: plainContract,
          mergeResult: mock(() => ({})),
        },
      })),
      getCollectors: mock(() => []),
    };

    const queue = mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
    let capturedHandler:
      | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
      | undefined;
    (queue.consume as any) = mock(
      async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
        capturedHandler = handler;
      },
    );

    await setupHealthCheckWorker({
      db: withEmptyStatusTables(mockDb) as unknown as Parameters<typeof setupHealthCheckWorker>[0]["db"],
      advisoryLock: mockAdvisoryLock,
      registry: mockRegistry,
      collectorRegistry: mockCollectorRegistry as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["collectorRegistry"],
      logger: mockLogger,
      registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
      signalService: mockSignalService,
      catalogClient: mockCatalogClient as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["catalogClient"],
      getEmitHook: () => undefined,
      cache: passthroughCache,
      slowCheckRuntime,
    });

    if (capturedHandler) {
      await capturedHandler({
        dueAt: new Date(),
        data: { configId: "config-1", systemId: "system-1", environmentId: null },
      }).catch(() => {});
    }

    const ranInFirstTick = collectorRan;
    if (afterFirstTick) {
      tick = 2;
      selectCallCount = 0;
      afterFirstTick();
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    return {
      collectorRan: ranInFirstTick,
      ranAfterFirstTick: collectorRan && !ranInFirstTick,
      runInserted,
      results,
    };
  }

  it("DEFERS a suspect slice when the lane is full — records nothing, never probes", async () => {
    const lane = new SuspectLane(1);
    lane.tryAdmit("other:slice:_"); // fill the only slot with a different slice
    const { collectorRan, runInserted } = await runWithBulkhead({
      recentRuns: [slowFail(), slowFail(), slowFail()],
      slowCheckRuntime: makeRuntime(lane),
    });

    // Deferred BEFORE the probe: no collector execution, no durable run row.
    expect(collectorRan).toBe(false);
    expect(runInserted).toBe(false);
  });

  it("starts the deferred run when it is its turn, and frees the slot after", async () => {
    const lane = new SuspectLane(1);
    lane.tryAdmit("other:slice:_");
    const { collectorRan, ranAfterFirstTick, runInserted } = await runWithBulkhead({
      recentRuns: [slowFail(), slowFail(), slowFail()],
      slowCheckRuntime: makeRuntime(lane),
      afterFirstTick: () => lane.release("other:slice:_"),
    });
    expect(collectorRan).toBe(false);
    expect(ranAfterFirstTick).toBe(true);
    expect(runInserted).toBe(true);
    expect(lane.active).toBe(0);
  });

  it("still starts the deferred run when a satellite reported the slice meanwhile", async () => {
    const lane = new SuspectLane(1);
    lane.tryAdmit("other:slice:_");
    const { ranAfterFirstTick } = await runWithBulkhead({
      recentRuns: [slowFail(), slowFail(), slowFail()],
      recentRunsLater: [
        { ...slowFail(), timestamp: new Date(Date.now() + 60_000), sourceId: "satellite-1" },
        slowFail(),
        slowFail(),
        slowFail(),
      ],
      slowCheckRuntime: makeRuntime(lane),
      afterFirstTick: () => lane.release("other:slice:_"),
    });
    expect(ranAfterFirstTick).toBe(true);
    expect(lane.active).toBe(0);
  });

  it("skips the deferred run when another pod ran the slice meanwhile", async () => {
    const lane = new SuspectLane(1);
    lane.tryAdmit("other:slice:_");
    const { ranAfterFirstTick } = await runWithBulkhead({
      recentRuns: [slowFail(), slowFail(), slowFail()],
      recentRunsLater: [
        { ...slowFail(), timestamp: new Date(Date.now() + 60_000) },
        slowFail(),
        slowFail(),
      ],
      slowCheckRuntime: makeRuntime(lane),
      afterFirstTick: () => lane.release("other:slice:_"),
    });
    expect(ranAfterFirstTick).toBe(false);
    expect(lane.active).toBe(0);
  });

  it("notes the shortened timeout on a failed probe, and only there", async () => {
    const shortened = await runWithBulkhead({
      recentRuns: [
        slowFail(),
        slowFail(),
        slowFail(),
        { environmentId: null, status: "healthy", latencyMs: 40, timestamp: new Date() },
      ],
      slowCheckRuntime: makeRuntime(new SuspectLane(1)),
      collectorError: "timed out",
    });
    expect(shortened.results[0]?.metadata?.shortenedTimeoutMs).toBe(1000);

    const full = await runWithBulkhead({
      recentRuns: [],
      slowCheckRuntime: makeRuntime(new SuspectLane(1)),
      collectorError: "timed out",
    });
    // The stand-in database takes no aggregate, so the same run is stored again.
    expect(full.results[0]).toBeDefined();
    expect(full.results[0]?.metadata).not.toHaveProperty("shortenedTimeoutMs");
  });

  it("runs a suspect slice when the lane has room, and frees the slot after", async () => {
    const lane = new SuspectLane(1);
    const { collectorRan, runInserted } = await runWithBulkhead({
      recentRuns: [slowFail(), slowFail(), slowFail()],
      slowCheckRuntime: makeRuntime(lane),
    });

    expect(collectorRan).toBe(true);
    expect(runInserted).toBe(true);
    // The slot was released in the executor's finally.
    expect(lane.active).toBe(0);
  });

  it("does NOT gate a healthy slice (no recent slow failures)", async () => {
    const lane = new SuspectLane(1);
    lane.tryAdmit("other:slice:_"); // lane full, but the slice is NOT suspect
    const { collectorRan, runInserted } = await runWithBulkhead({
      recentRuns: [
        { environmentId: null, status: "healthy", latencyMs: 40, timestamp: new Date() },
      ],
      slowCheckRuntime: makeRuntime(lane),
    });

    // Healthy slices never touch the lane, so a full lane doesn't defer them.
    expect(collectorRan).toBe(true);
    expect(runInserted).toBe(true);
  });
});

describe("executeHealthCheckJob - run captures", () => {
  async function runOnce({ statusCode }: { statusCode: number }) {
    const mockDb = createMockDb();
    const mockQueueManager = createMockQueueManager();
    const mockCatalogClient = createMockCatalogClient();
    (mockCatalogClient.getSystem as any) = mock(async () => ({
      id: "system-1",
      name: "web-01",
    }));

    let selectCallCount = 0;
    (mockDb.select as any) = mock(() => {
      selectCallCount++;
      if (selectCallCount === 1) {
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() =>
                Promise.resolve([
                  {
                    configId: "config-1",
                    configName: "checkout",
                    strategyId: "test-strategy",
                    config: { timeout: 5000 },
                    collectors: [
                      {
                        id: "col-1",
                        collectorId: "test-collector",
                        config: {},
                        assertions: [
                          { field: "code", operator: "equals", value: 200 },
                        ],
                      },
                    ],
                    interval: 45,
                    enabled: true,
                    paused: false,
                    includeLocal: true,
                    satelliteIds: [],
                  },
                ]),
              ),
            })),
          })),
        };
      }
      return {
        from: mock(() => ({
          innerJoin: mock(() => ({
            where: mock(() => Promise.resolve([])),
          })),
        })),
      };
    });

    const insertedValues: Record<string, unknown>[] = [];
    (mockDb.insert as any) = mock(() => ({
      values: mock((vals: Record<string, unknown>) => {
        insertedValues.push(vals);
        return Object.assign(Promise.resolve(), {
          onConflictDoUpdate: mock(() => Promise.resolve()),
          onConflictDoNothing: mock(() => Promise.resolve()),
          returning: mock(() => Promise.resolve([{ id: "run-1" }])),
        });
      }),
    }));
    const deletes: unknown[] = [];
    (mockDb.delete as any) = mock((table: unknown) => {
      deletes.push(table);
      return { where: mock(() => Promise.resolve()) };
    });

    const resultSchema = z.object({
      code: z.number(),
      body: healthResultString({ "x-ephemeral": true }),
    });
    const mockCollectorRegistry = {
      getCollector: mock(() => ({
        collector: {
          id: "test-collector",
          execute: mock(async () => ({
            result: { code: statusCode, body: "<h1>hello</h1>" },
          })),
          config: new Versioned({ version: 1, schema: z.object({}) }),
          result: new Versioned({ version: 1, schema: resultSchema }),
          resultContract: plainContract,
          mergeResult: mock(() => ({})),
        },
      })),
      getCollectors: mock(() => []),
    };

    const queue =
      mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
    let capturedHandler:
      | ((job: { data: HealthCheckJobPayload; dueAt?: Date }) => Promise<void>)
      | undefined;
    (queue.consume as any) = mock(
      async ({
          consumer: handler,
        }: {
          consumer: (job: { data: HealthCheckJobPayload }) => Promise<void>;
        }) => {
        capturedHandler = handler;
      },
    );

    await setupHealthCheckWorker({
      db: withEmptyStatusTables(mockDb) as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["db"],
      advisoryLock: mockAdvisoryLock,
      registry: createMockRegistry(),
      collectorRegistry: mockCollectorRegistry as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["collectorRegistry"],
      logger: createMockLogger(),
      registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
      signalService: createMockSignalService(),
      catalogClient: mockCatalogClient as unknown as Parameters<
        typeof setupHealthCheckWorker
      >[0]["catalogClient"],
      getEmitHook: () => undefined,
      cache: passthroughCache,
      slowCheckRuntime: null,
    });
    await capturedHandler?.({
      dueAt: new Date(),
      data: { configId: "config-1", systemId: "system-1", environmentId: null },
    }).catch(() => {});

    const runInsert = insertedValues.find(
      (vals) => "status" in vals && "result" in vals && "latencyMs" in vals,
    );
    const captureInsert = insertedValues.find(
      (vals) => "captures" in vals && "runId" in vals,
    );
    return { runInsert, captureInsert, deletes };
  }

  it("lifts the raw response out of the run row into a capture row", async () => {
    const { runInsert, captureInsert } = await runOnce({ statusCode: 500 });
    expect(runInsert?.status).toBe("unhealthy");
    const entry = (
      runInsert?.result as {
        metadata: { collectors: Record<string, Record<string, unknown>> };
      }
    ).metadata.collectors["col-1"];
    // Neither the transient capture nor the ephemeral body reach the run row.
    expect(entry).not.toHaveProperty("_capture");
    expect(entry).not.toHaveProperty("body");
    expect(captureInsert).toMatchObject({
      runId: "run-1",
      configurationId: "config-1",
      systemId: "system-1",
      healthy: false,
      captures: {
        "col-1": {
          sections: [{ kind: "body", field: "body", text: "<h1>hello</h1>" }],
        },
      },
    });
  });

  it("a healthy run's capture replaces the previous healthy capture of the slice", async () => {
    const { captureInsert, deletes } = await runOnce({ statusCode: 200 });
    expect(captureInsert).toMatchObject({ runId: "run-1", healthy: true });
    // The previous healthy capture of the slice is deleted first.
    expect(deletes.length).toBeGreaterThan(0);
  });

  it("a failing run never deletes another capture", async () => {
    const { deletes } = await runOnce({ statusCode: 503 });
    expect(deletes).toEqual([]);
  });
});
