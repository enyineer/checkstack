import { describe, it, expect, mock } from "bun:test";
import {
  createMockLogger,
  createMockQueueManager,
  createMockDb,
  createMockSignalService, createWorkerRegistrar } from "@checkstack/test-utils-backend";
import {
  type HealthCheckRegistry,
  Versioned,
  VersionedAggregated,
  aggregatedCounter,
  configSecret,
  z,
} from "@checkstack/backend-api";
import {
  createMaskingContext,
  type InternalSecretsService,
  type SecretResolverService,
} from "@checkstack/secrets-backend";
import {
  setupHealthCheckWorker,
  type HealthCheckJobPayload,
} from "./queue-executor";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Regression: strategy/collector config secrets inflated just before a run
 * (internal markers and `${{ secrets.* }}` references) must be MASKED out of
 * everything persisted from the run - the collector error, the stored
 * collector result, and the run message - exactly like `secretEnv` values.
 */

const SECRET_VALUE = "sup3r-s3cret-api-token";

type WorkerDeps = Parameters<typeof setupHealthCheckWorker>[0];

const registry: HealthCheckRegistry = {
  getStrategy: mock((id: string) => ({
    id,
    displayName: "Mock Strategy",
    description: "Mock",
    config: new Versioned({
      version: 1,
      schema: z.object({ timeout: z.number().default(30_000) }),
    }),
    result: new Versioned({ version: 1, schema: z.object({}) }),
    aggregatedResult: new VersionedAggregated({
      version: 1,
      fields: { count: aggregatedCounter({}) },
    }),
    createClient: mock(async () => ({
      client: { exec: mock(async () => ({})) },
      close: mock(() => {}),
    })),
    mergeResult: mock(() => ({})),
  })),
  register: mock(() => {}),
  getStrategies: mock(() => []),
  getStrategiesWithMeta: mock(() => []),
} as unknown as HealthCheckRegistry;

const internalSecrets: InternalSecretsService = {
  set: async () => {},
  get: async () => undefined,
  delete: async () => {},
};

const secretResolver = {
  resolveSecret: async () => SECRET_VALUE,
  resolveBySchema: async () => {
    throw new Error("not used");
  },
  resolveForRun: async ({ secretEnv }: { secretEnv: Record<string, string> }) => {
    const env: Record<string, string> = {};
    for (const key of Object.keys(secretEnv)) env[key] = SECRET_VALUE;
    return { env, masking: createMaskingContext({ values: [SECRET_VALUE] }) };
  },
} as unknown as SecretResolverService;

describe("executeHealthCheckJob - inflated config secret masking", () => {
  it("masks a collector-config secret echoed in the collector error and result", async () => {
    const mockDb = createMockDb();
    const mockQueueManager = createMockQueueManager();

    let selectCallCount = 0;
    Object.assign(mockDb, {
      select: mock(() => {
        selectCallCount++;
        const rows =
          selectCallCount === 1
            ? [
                {
                  configId: "config-1",
                  configName: "api",
                  strategyId: "test-strategy",
                  config: { timeout: 5000 },
                  collectors: [
                    {
                      id: "col-1",
                      collectorId: "test-collector",
                      config: { token: "${{ secrets.API_TOKEN }}" },
                      assertions: [],
                    },
                  ],
                  interval: 60,
                  enabled: true,
                  paused: false,
                  includeLocal: true,
                  satelliteIds: [],
                },
              ]
            : [];
        return {
          from: mock(() => ({
            innerJoin: mock(() => ({
              where: mock(() => Promise.resolve(rows)),
            })),
          })),
        };
      }),
    });

    const insertedValues: Record<string, unknown>[] = [];
    Object.assign(mockDb, {
      insert: mock(() => ({
        values: mock((vals: Record<string, unknown>) => {
          insertedValues.push(vals);
          return Object.assign(Promise.resolve(), {
            onConflictDoUpdate: mock(() => Promise.resolve()),
            onConflictDoNothing: mock(() => Promise.resolve()),
            returning: mock(() => Promise.resolve([])),
          });
        }),
      })),
    });

    let seenToken: unknown;
    const collectorRegistry = {
      register: mock(() => {}),
      getCollector: mock(() => ({
        collector: {
          id: "test-collector",
          execute: mock(async ({ config }: { config: { token: string } }) => {
            seenToken = config.token;
            return {
              result: { echoed: `token=${config.token}` },
              error: `401 for token ${config.token}`,
            };
          }),
          config: new Versioned({
            version: 1,
            schema: z.object({ token: configSecret({ id: "token" }) }),
          }),
          result: new Versioned({
            version: 1,
            schema: z.object({ echoed: z.string() }),
          }),
          mergeResult: mock(() => ({})),
        },
      })),
      getCollectors: mock(() => []),
    };

    const queue =
      mockQueueManager.getQueue<HealthCheckJobPayload>("health-checks");
    let capturedHandler:
      | ((job: { data: HealthCheckJobPayload }) => Promise<void>)
      | undefined;
    Object.assign(queue, {
      consume: mock(
        async (
          handler: (job: { data: HealthCheckJobPayload }) => Promise<void>,
        ) => {
          capturedHandler = handler;
        },
      ),
    });

    await setupHealthCheckWorker({
      db: mockDb as unknown as WorkerDeps["db"],
      advisoryLock: {
        tryAcquire: async () => ({ release: async () => {} }),
        withXactLock: <T>({ fn }: { key: string; fn: () => Promise<T> }) =>
          fn(),
      } as WorkerDeps["advisoryLock"],
      registry,
      collectorRegistry:
        collectorRegistry as unknown as WorkerDeps["collectorRegistry"],
      logger: createMockLogger(),
      registerWorker: createWorkerRegistrar({
        pluginId: "healthcheck",
        queueManager: mockQueueManager,
      }),
      signalService: createMockSignalService(),
      catalogClient: {
        getSystem: mock(async () => ({ id: "system-1", name: "api-01" })),
        resolveSystemEnvironments: mock(async () => []),
        notifySystemSubscribers: mock(async () => ({ notifiedCount: 0 })),
      } as unknown as WorkerDeps["catalogClient"],
      notificationClient: {
        notifyForSubscription: () => Promise.resolve({ notifiedCount: 0 }),
      } as unknown as WorkerDeps["notificationClient"],
      maintenanceClient: {
        hasActiveMaintenanceWithSuppression: mock(async () => ({
          suppressed: false,
        })),
      } as unknown as WorkerDeps["maintenanceClient"],
      incidentClient: {
        hasActiveIncidentWithSuppression: mock(async () => ({
          suppressed: false,
        })),
      } as unknown as WorkerDeps["incidentClient"],
      getEmitHook: () => undefined,
      cache: createStubHealthCheckCache(),
      slowCheckRuntime: null,
      internalSecrets,
      secretResolver,
    });

    expect(capturedHandler).toBeDefined();
    await capturedHandler?.({
      data: { configId: "config-1", systemId: "system-1", environmentId: null },
    }).catch(() => {});

    // The collector really received the inflated value...
    expect(seenToken).toBe(SECRET_VALUE);

    // ...but nothing persisted from the run contains it.
    const runInsert = insertedValues.find(
      (vals) => "status" in vals && "result" in vals,
    );
    expect(runInsert).toBeDefined();
    const stored = JSON.stringify(runInsert?.result);
    expect(stored).not.toContain(SECRET_VALUE);
    expect(stored).toContain("401 for token ****");
    expect(stored).toContain("token=****");
  });
});
