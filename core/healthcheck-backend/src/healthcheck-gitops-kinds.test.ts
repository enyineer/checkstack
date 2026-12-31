import { describe, it, expect, mock, beforeEach } from "bun:test";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import {
  buildHealthcheckKind,
  buildSystemHealthcheckExtension,
  gitOpsInheritedFields,
} from "./healthcheck-gitops-kinds";
import { createStubHealthCheckCache } from "./cache-test-stub";
import type {
  HealthCheckConfiguration,
  CreateHealthCheckConfiguration,
  UpdateHealthCheckConfiguration,
  InheritableAssignmentField,
} from "@checkstack/healthcheck-common";
import { z } from "zod";
import {
  defineCollectorResult,
  type CollectorResultContract,
  Versioned,
  migrationChain,
} from "@checkstack/common";

/**
 * Tests for the healthcheck-backend's GitOps entity kind registrations.
 *
 * Exercises reconcile/delete for kind: Healthcheck and the
 * System → healthchecks extension in isolation with mock services.
 */

// The System extension's reconcile converges the per-env recurring jobs via
// `reconcileHealthCheckJobs`. That path has its own dedicated tests
// (schedule-reconciler.test.ts); here we feed it EMPTY db/catalog/queue stubs so
// it is a safe no-op and these tests can focus on the association logic.
// (A `mock.module` would leak process-wide and break schedule-reconciler.test.)
/** Change-log rows the kinds append (see config-change-log.ts). */
const changeLogInserts: Array<Record<string, unknown>> = [];
function emptyReconcileDbStub() {
  return {
    insert: () => ({
      values: async (values: Record<string, unknown>) => {
        changeLogInserts.push(values);
      },
    }),
    select: () => ({
      from: () => ({
        innerJoin: () => ({ where: () => Promise.resolve([]) }),
        groupBy: () => Promise.resolve([]),
      }),
    }),
  } as never;
}
function emptyReconcileQueueManager() {
  return {
    getQueue: () => ({
      scheduleRecurring: async () => "job-123",
      listRecurringJobs: async () => [],
      getRecurringJobDetails: async () => undefined,
      cancelRecurring: async () => {},
    }),
  } as never;
}
const emptyCatalogClient = () =>
  ({ resolveSystemEnvironments: async () => [] }) as never;

// ─── Mock Healthcheck Service ──────────────────────────────────────────────

interface MockConfig {
  id: string;
  name: string;
  strategyId: string;
  config: Record<string, unknown>;
  intervalSeconds: number;
  collectors?: unknown[];
  paused: boolean;
  createdAt: Date;
  updatedAt: Date;
}

interface MockAssociation {
  systemId: string;
  configurationId: string;
  enabled: boolean;
  notificationPolicy?: {
    suppressDeEscalations: boolean;
  };
  inherit?: InheritableAssignmentField[];
  recoverySeconds?: number | null;
}

/** Like the real service: the write transaction's last statement is the hook. */
type MockWriteOptions = { inTransaction?: (args: Record<string, unknown>) => Promise<void> };
const mockTx = { execute: async () => {} };
const runInTransaction = (
  options: MockWriteOptions | undefined,
  args: Record<string, unknown> = {},
) => options?.inTransaction?.({ tx: mockTx, ...args });

function createMockService() {
  const configs: MockConfig[] = [];
  const associations: MockAssociation[] = [];

  const service = {
    configs,
    associations,
    createConfiguration: mock(
      async (data: CreateHealthCheckConfiguration, options?: MockWriteOptions) => {
      const config: MockConfig = {
        id: `hc-${configs.length + 1}`,
        name: data.name,
        strategyId: data.strategyId,
        config: data.config,
        intervalSeconds: data.intervalSeconds,
        collectors: data.collectors,
        paused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      configs.push(config);
      await runInTransaction(options, { id: config.id });
      return config as unknown as HealthCheckConfiguration;
    }),
    redactConfiguration: (config: HealthCheckConfiguration) => ({
      ...config,
      config: { ...config.config },
    }),
    updateConfiguration: mock(
      async (id: string, data: UpdateHealthCheckConfiguration) => {
        const config = configs.find((c) => c.id === id);
        if (config) {
          Object.assign(config, data, { updatedAt: new Date() });
        }
        return config as unknown as HealthCheckConfiguration | undefined;
      },
    ),
    // The kind calls the detailed variant; it reports the assignment rows a
    // defaults change rewrote (none in this in-memory mock).
    updateConfigurationDetailed: async (
      id: string,
      data: UpdateHealthCheckConfiguration,
      options?: MockWriteOptions,
    ) => {
      const configuration = await service.updateConfiguration(id, data);
      if (configuration) await runInTransaction(options, { configuration });
      return configuration
        ? { configuration, propagation: { rewrites: [] } }
        : undefined;
    },
    deleteConfiguration: mock(async (id: string, options?: MockWriteOptions) => {
      const idx = configs.findIndex((c) => c.id === id);
      if (idx >= 0) configs.splice(idx, 1);
      await runInTransaction(options);
    }),
    associateSystem: mock(
      async (
        props: {
          systemId: string;
          configurationId: string;
          enabled?: boolean;
          notificationPolicy?: MockAssociation["notificationPolicy"];
          inherit?: InheritableAssignmentField[];
          recoverySeconds?: number | null;
        },
        options?: MockWriteOptions,
      ) => {
        const existing = associations.find(
          (a) =>
            a.systemId === props.systemId &&
            a.configurationId === props.configurationId,
        );
        if (existing) {
          existing.enabled = props.enabled ?? true;
          existing.notificationPolicy = props.notificationPolicy;
          existing.inherit = props.inherit;
          existing.recoverySeconds = props.recoverySeconds;
        } else {
          associations.push({
            systemId: props.systemId,
            configurationId: props.configurationId,
            enabled: props.enabled ?? true,
            notificationPolicy: props.notificationPolicy,
            inherit: props.inherit,
            recoverySeconds: props.recoverySeconds,
          });
        }
        await runInTransaction(options);
        return { enabled: props.enabled ?? true };
      },
    ),
    getInheritedFields: mock(
      async ({ systemId, configurationId }: { systemId: string; configurationId: string }) =>
        associations.find(
          (a) => a.systemId === systemId && a.configurationId === configurationId,
        )?.inherit,
    ),
    disassociateSystem: mock(
      async (
        systemId: string,
        configurationId: string,
        options?: MockWriteOptions,
      ) => {
        const idx = associations.findIndex(
          (a) =>
            a.systemId === systemId && a.configurationId === configurationId,
        );
        if (idx >= 0) associations.splice(idx, 1);
        await runInTransaction(options);
      },
    ),
    getSystemConfigurations: mock(async (systemId: string) => {
      return associations
        .filter((a) => a.systemId === systemId)
        .map((a) => {
          const config = configs.find((c) => c.id === a.configurationId);
          return config as unknown as HealthCheckConfiguration;
        })
        .filter(Boolean);
    }),
    // The shared write path reads the assignment before/after a GitOps write
    // (to skip unchanged re-applies) and the assigned systems before a delete.
    getSystemAssociations: mock(async (systemId: string) =>
      associations
        .filter((a) => a.systemId === systemId)
        .map((a) => ({
          configurationId: a.configurationId,
          enabled: a.enabled,
          notificationPolicy: a.notificationPolicy,
          inheritedFields: a.inherit,
          recoverySeconds: a.recoverySeconds,
        })),
    ),
    getAssignedSystemIds: mock(async (configurationId: string) =>
      associations
        .filter((a) => a.configurationId === configurationId)
        .map((a) => a.systemId),
    ),
    getConfiguration: mock(async (id: string) => {
      const config = configs.find((c) => c.id === id);
      // A snapshot, like a real DB read (the update mutates in place).
      return (config ? { ...config, config: { ...config.config } } : undefined) as unknown as
        | HealthCheckConfiguration
        | undefined;
    }),
  };
  return service;
}

// ─── Mock Registries ───────────────────────────────────────────────────────

const postgresConfigSchema = z.object({
  host: z.string(),
  port: z.number().optional(),
  database: z.string(),
  user: z.string(),
  password: z.string(),
});

const cpuCollectorConfigSchema = z.object({
  warningThreshold: z.number().optional(),
});

function createMockHealthCheckRegistry() {
  const strategies = new Map<
    string,
    { strategy: any; ownerPluginId: string; qualifiedId: string }
  >();

  const strategy = {
    id: "postgres",
    displayName: "PostgreSQL",
    description: "test",
    config: new Versioned({
      version: 1,
      schema: postgresConfigSchema,
    }),
  };

  // Register a test strategy
  strategies.set("postgres", {
    strategy,
    ownerPluginId: "mock",
    qualifiedId: "postgres",
  });

  return {
    getStrategy: (id: string) => strategies.get(id)?.strategy as ReturnType<import("@checkstack/healthcheck-backend-api").HealthCheckRegistry["getStrategy"]>,
    getStrategies: () =>
      [...strategies.values()].map(s => s.strategy) as ReturnType<import("@checkstack/healthcheck-backend-api").HealthCheckRegistry["getStrategies"]>,
    getStrategiesWithMeta: () => [...strategies.values()] as any,
    register: () => {},
  };
}

const cpuResultSchema = z.object({ usagePercent: z.number() });
const cpuResultContract = defineCollectorResult({
  schema: cpuResultSchema,
  assertable: {
    usagePercent: { label: "CPU usage", symptom: "had an unexpected value", kind: "percent", unit: "%" },
  },
});

function createMockCollectorRegistry() {
  const collectors = new Map<
    string,
    {
      qualifiedId: string;
      collector: {
        config: Versioned<unknown>;
        result: Versioned<unknown>;
        resultContract: CollectorResultContract<unknown, string>;
      };
    }
  >();

  collectors.set("collector-hardware.cpu", {
    qualifiedId: "collector-hardware.cpu",
    collector: {
      config: new Versioned({
        version: 1,
        schema: cpuCollectorConfigSchema,
      }),
      result: new Versioned({ version: 1, schema: cpuResultSchema }),
      resultContract: cpuResultContract,
    },
  });

  return {
    getCollector: (id: string) => collectors.get(id) as ReturnType<import("@checkstack/healthcheck-backend-api").CollectorRegistry["getCollector"]>,
    getCollectors: () =>
      [...collectors.values()] as ReturnType<import("@checkstack/healthcheck-backend-api").CollectorRegistry["getCollectors"]>,
    getCollectorsForPlugin: () => [],
    register: () => {},
  };
}

// ─── Test Context ──────────────────────────────────────────────────────────

const mockContext: ReconcileContext = {
  logger: {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  },
  resolveEntityRef: async () => undefined,
  resolveSecretsBySchema: async <T>(params: { value: T }): Promise<{ resolved: T; warnings: string[] }> =>
    ({ resolved: params.value, warnings: [] }),
};

// ─── Tests: kind: Healthcheck ──────────────────────────────────────────────

describe("Healthcheck GitOps Kind: Healthcheck", () => {
  let mockService: ReturnType<typeof createMockService>;
  let mockHCRegistry: ReturnType<typeof createMockHealthCheckRegistry>;
  let mockCollectorRegistry: ReturnType<typeof createMockCollectorRegistry>;

  let mockCache: ReturnType<typeof createStubHealthCheckCache>;

  beforeEach(() => {
    mockService = createMockService();
    mockHCRegistry = createMockHealthCheckRegistry();
    mockCollectorRegistry = createMockCollectorRegistry();
    mockCache = createStubHealthCheckCache();
  });

  function buildKind() {
    const mockDeps = {
      createService: () => mockService as any,
      getHealthCheckRegistry: () => mockHCRegistry as any,
      getCollectorRegistry: () => mockCollectorRegistry as any,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => mockCache,
    };
    return buildHealthcheckKind(mockDeps);
  }

  it("creates a new healthcheck configuration and returns entityId", async () => {
    const kind = buildKind();

    const result = await kind.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "payment-db-check", title: "Payment DB Health" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          config: {
            host: "db.internal",
            port: 5432,
            database: "payments",
            user: "monitor",
            password: "secret",
          },
        },
      },
      context: mockContext,
    });

    expect(result.entityId).toBe("hc-1");
    expect(mockService.createConfiguration).toHaveBeenCalledTimes(1);
    expect(mockService.configs).toHaveLength(1);
    expect(mockService.configs[0].name).toBe("Payment DB Health");
    expect(mockService.configs[0].strategyId).toBe("postgres");
  });

  it("creates a new configuration when existingEntityId is a pending error record", async () => {
    const kind = buildKind();

    const result = await kind.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "payment-db-check" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          config: {
            host: "db.internal",
            port: 5432,
            database: "payments",
            user: "monitor",
            password: "secret",
          },
        },
      },
      existingEntityId: "pending-12345",
      context: mockContext,
    });

    expect(result.entityId).toBe("hc-1");
    expect(mockService.createConfiguration).toHaveBeenCalledTimes(1);
    expect(mockService.updateConfiguration).not.toHaveBeenCalled();
    expect(mockService.configs).toHaveLength(1);
  });

  it("updates an existing configuration using existingEntityId", async () => {
    const kind = buildKind();

    mockService.configs.push({
      id: "hc-existing",
      name: "Old Name",
      strategyId: "postgres",
      config: {},
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const result = await kind.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "payment-db-check", title: "Updated Check" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 15,
          config: {
            host: "db.new",
            port: 5432,
            database: "payments",
            user: "monitor",
            password: "new-secret",
          },
        },
      },
      existingEntityId: "hc-existing",
      context: mockContext,
    });

    expect(result.entityId).toBe("hc-existing");
    expect(mockService.updateConfiguration).toHaveBeenCalledTimes(1);
    expect(mockService.createConfiguration).not.toHaveBeenCalled();
    expect(mockService.configs[0].name).toBe("Updated Check");
    // A real change is logged as a GitOps update, with the secret masked.
    const logged = changeLogInserts.at(-1);
    expect(logged).toMatchObject({
      configurationId: "hc-existing",
      action: "updated",
      source: "gitops",
      actor: "GitOps",
    });
    expect(JSON.stringify(logged)).not.toContain("new-secret");
  });

  it("creates the check again when the tracked one no longer exists", async () => {
    const result = await buildKind().reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "payment-db-check" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 15,
          config: {
            host: "db",
            port: 5432,
            database: "payments",
            user: "monitor",
            password: "secret",
          },
        },
      },
      existingEntityId: "hc-gone",
      context: mockContext,
    });

    expect(mockService.updateConfiguration).not.toHaveBeenCalled();
    expect(mockService.configs).toHaveLength(1);
    expect(result.entityId).toBe(mockService.configs[0].id);
    expect(result.entityId).not.toBe("hc-gone");
  });

  it("deletes a configuration by entityId", async () => {
    const kind = buildKind();

    mockService.configs.push({
      id: "hc-del",
      name: "To Delete",
      strategyId: "postgres",
      config: {},
      intervalSeconds: 30,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await kind.delete!({
      entityName: "old-check",
      entityId: "hc-del",
      context: mockContext,
    });

    expect(mockService.deleteConfiguration).toHaveBeenCalledWith(
      "hc-del",
      expect.anything(),
    );
    expect(mockService.configs).toHaveLength(0);
  });

  it("skips delete when entityId is missing", async () => {
    const kind = buildKind();

    await kind.delete!({
      entityName: "unknown-check",
      context: mockContext,
    });

    expect(mockService.deleteConfiguration).not.toHaveBeenCalled();
  });

  it("throws on unknown strategy", async () => {
    const kind = buildKind();

    await expect(
      kind.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "bad-check" },
          spec: {
            strategy: "nonexistent",
            intervalSeconds: 30,
            config: {},
          },
        },
        context: mockContext,
      }),
    ).rejects.toThrow(/Unknown health check strategy "nonexistent"/);
  });

  it("validates config against strategy schema", async () => {
    const kind = buildKind();

    await expect(
      kind.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "bad-config" },
          spec: {
            strategy: "postgres",
            intervalSeconds: 30,
            config: {
              // Missing required fields: host, database, user, password
              port: "not-a-number",
            },
          },
        },
        context: mockContext,
      }),
    ).rejects.toThrow(/config validation failed/);
  });

  it("migrates an OLD-shape authored config forward and stores the migrated value", async () => {
    // A strategy at version 2 whose v1->v2 migration drops a removed
    // `legacyMode` key. Authored gitops YAML still in the v1 shape (carrying
    // `legacyMode`) must be migrated forward and applied, not rejected.
    const v2Schema = z.object({ host: z.string() });
    const versionedStrategy = {
      id: "postgres",
      displayName: "PostgreSQL",
      description: "test",
      config: new Versioned({
        version: 2,
        schema: v2Schema,
        migrations: migrationChain<{ host: string; legacyMode?: unknown }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "Drop removed legacyMode key",
          migrate: ({ legacyMode: _legacyMode, ...rest }) => rest,
        }),
      }),
    };
    mockHCRegistry.getStrategiesWithMeta = () =>
      [
        { strategy: versionedStrategy, ownerPluginId: "mock", qualifiedId: "postgres" },
      ] as any;

    const kind = buildKind();

    const result = await kind.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "legacy-check" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          // Old v1 shape: carries the now-removed `legacyMode`.
          config: { host: "db.legacy", legacyMode: true },
        },
      },
      context: mockContext,
    });

    expect(result.entityId).toBe("hc-1");
    // The MIGRATED config (legacyMode dropped) is what gets stored.
    expect(mockService.configs[0].config).toEqual({ host: "db.legacy" });
  });

  it("rejects a genuine typo the migration does not account for (strict)", async () => {
    const v2Schema = z.object({ host: z.string() });
    const versionedStrategy = {
      id: "postgres",
      displayName: "PostgreSQL",
      description: "test",
      config: new Versioned({
        version: 2,
        schema: v2Schema,
        migrations: migrationChain<{ host: string; legacyMode?: unknown }>().step({
          fromVersion: 1,
          toVersion: 2,
          description: "Drop removed legacyMode key",
          migrate: ({ legacyMode: _legacyMode, ...rest }) => rest,
        }),
      }),
    };
    mockHCRegistry.getStrategiesWithMeta = () =>
      [
        { strategy: versionedStrategy, ownerPluginId: "mock", qualifiedId: "postgres" },
      ] as any;

    const kind = buildKind();

    await expect(
      kind.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "typo-check" },
          spec: {
            strategy: "postgres",
            intervalSeconds: 30,
            // `hsot` is a genuine typo no migration accounts for.
            config: { host: "db.local", hsot: "oops" },
          },
        },
        context: mockContext,
      }),
    ).rejects.toThrow(/config validation failed/);
  });

  it("validates collector configs against collector registry schemas", async () => {
    const kind = buildKind();

    await expect(
      kind.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "bad-collector" },
          spec: {
            strategy: "postgres",
            intervalSeconds: 30,
            config: {
              host: "db.local",
              database: "test",
              user: "root",
              password: "pass",
            },
            collectors: [
              {
                collectorId: "unknown-collector",
                config: {},
              },
            ],
          },
        },
        context: mockContext,
      }),
    ).rejects.toThrow(/Unknown check item "unknown-collector"/);
  });

  it("accepts valid collector configs", async () => {
    const kind = buildKind();

    const result = await kind.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "with-collector" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          config: {
            host: "db.local",
            database: "test",
            user: "root",
            password: "pass",
          },
          collectors: [
            {
              collectorId: "collector-hardware.cpu",
              config: { warningThreshold: 90 },
            },
          ],
        },
      },
      context: mockContext,
    });

    expect(result.entityId).toBe("hc-1");
    expect(mockService.createConfiguration).toHaveBeenCalledTimes(1);
    // Regression guard: GitOps must invalidate the status cache (a create could
    // affect any system's rollup), otherwise every pod serves stale health.
    expect(mockCache.invalidateAllSystems).toHaveBeenCalledTimes(1);
  });
});

describe("Healthcheck GitOps Kind: assertion fields", () => {
  it("validate rejects an assertion on a field the collector does not declare", async () => {
    const kind = buildHealthcheckKind({
      createService: () => createMockService() as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => createMockCollectorRegistry() as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => createStubHealthCheckCache(),
    });
    const issues = await kind.validate?.({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "cpu" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          config: { host: "db.local", database: "test", user: "root", password: "pass" },
          collectors: [
            {
              collectorId: "collector-hardware.cpu",
              config: { warningThreshold: 90 },
              assertions: [
                { field: "usagePercent", operator: "lessThan", value: 90 },
                { field: "usage", operator: "lessThan", value: 90 },
              ],
            },
          ],
        },
      },
    });
    expect(issues).toEqual([
      {
        path: "collectors[0].assertions[1].field",
        message: expect.stringContaining("Use one of: usagePercent"),
      },
    ]);
  });

  it("validate grades v2 groups against the collector's result contract", async () => {
    const kind = buildHealthcheckKind({
      createService: () => createMockService() as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => createMockCollectorRegistry() as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => createStubHealthCheckCache(),
    });
    const validate = (assertions: unknown[]) =>
      kind.validate?.({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "cpu" },
          spec: {
            strategy: "postgres",
            intervalSeconds: 30,
            config: { host: "db.local", database: "test", user: "root", password: "pass" },
            collectors: [
              {
                collectorId: "collector-hardware.cpu",
                config: { warningThreshold: 90 },
                assertions,
              },
            ],
          },
        },
      });
    // A valid v2 set: a degraded group with an optional member.
    expect(
      await validate([
        {
          kind: "group",
          mode: "any",
          severity: "degraded",
          rules: [
            { field: "usagePercent", operator: "lessThan", value: 80 },
            { field: "usagePercent", operator: "exists", optional: true },
          ],
        },
      ]),
    ).toEqual([]);
    // A group member on an undeclared field, and an operator that does not
    // fit a percent field.
    expect(
      await validate([
        {
          kind: "group",
          mode: "all",
          rules: [
            { field: "load", operator: "lessThan", value: 2 },
            { field: "usagePercent", operator: "contains", value: "9" },
          ],
        },
      ]),
    ).toEqual([
      {
        path: "collectors[0].assertions[0].rules[0].field",
        message: expect.stringContaining("Use one of: usagePercent"),
      },
      {
        path: "collectors[0].assertions[0].rules[1].operator",
        message: expect.stringContaining("does not fit CPU usage"),
      },
    ]);
  });
});

// ─── Tests: collector duplicate guard on the GitOps path ───────────────────

describe("Healthcheck GitOps Kind: collector duplicate guard", () => {
  const guardedSchema = z.object({ target: z.string() });

  function buildGuardedKind({ duplicate }: { duplicate: boolean }) {
    const service = createMockService();
    const locks: string[] = [];
    const checkDuplicate = mock(async () =>
      duplicate
        ? { path: ["target"], message: "Already alerting on this target" }
        : undefined,
    );
    const base = createMockCollectorRegistry();
    const guarded = {
      qualifiedId: "guarded.collector",
      collector: {
        config: new Versioned({ version: 1, schema: guardedSchema }),
        duplicateKey: ({ config }: { config: { target: string } }) =>
          config.target,
        checkDuplicate,
      },
    };
    const registry = {
      ...base,
      getCollector: (id: string) =>
        id === "guarded.collector"
          ? (guarded as never)
          : base.getCollector(id),
      getCollectors: () => [...base.getCollectors(), guarded as never],
    };
    const db = {
      ...(emptyReconcileDbStub() as object),
      transaction: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          execute: async () => {
            locks.push("lock");
          },
        }),
    };
    const kind = buildHealthcheckKind({
      createService: () => service as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => registry as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => db as never,
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => createStubHealthCheckCache(),
    });
    return { kind, service, checkDuplicate, locks };
  }

  const entity = (name: string) => ({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Healthcheck",
    metadata: { name },
    spec: {
      strategy: "postgres",
      intervalSeconds: 30,
      config: {
        host: "db.local",
        database: "test",
        user: "root",
        password: "pass",
      },
      collectors: [{ collectorId: "guarded.collector", config: { target: "a" } }],
    },
  });

  it("takes the advisory lock and writes when the collector reports no duplicate", async () => {
    const { kind, service, checkDuplicate, locks } = buildGuardedKind({
      duplicate: false,
    });
    const result = await kind.reconcile({
      entity: entity("alert-a") as never,
      context: mockContext,
    });
    expect(result.entityId).toBe("hc-1");
    expect(checkDuplicate).toHaveBeenCalledTimes(1);
    expect(locks).toHaveLength(1);
    expect(service.createConfiguration).toHaveBeenCalledTimes(1);
  });

  it("rejects a GitOps create that duplicates an existing guarded check, writing nothing", async () => {
    const { kind, service } = buildGuardedKind({ duplicate: true });
    await expect(
      kind.reconcile({
        entity: entity("alert-b") as never,
        context: mockContext,
      }),
    ).rejects.toThrow(/Already alerting on this target/);
    expect(service.createConfiguration).not.toHaveBeenCalled();
  });

  it("guards the update path too and excludes the check itself", async () => {
    const { kind, service, checkDuplicate } = buildGuardedKind({
      duplicate: true,
    });
    // The guard re-checks an EXISTING check (a missing one writes nothing).
    service.configs.push({
      id: "hc-existing",
      name: "alert-c",
      strategyId: "postgres",
      config: {},
      intervalSeconds: 30,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await expect(
      kind.reconcile({
        entity: entity("alert-c") as never,
        existingEntityId: "hc-existing",
        context: mockContext,
      } as never),
    ).rejects.toThrow(/Already alerting on this target/);
    expect(service.updateConfiguration).not.toHaveBeenCalled();
    const call = checkDuplicate.mock.calls[0] as unknown as [
      { existingConfigurationId?: string },
    ];
    expect(call[0].existingConfigurationId).toBe("hc-existing");
  });
});

// ─── Tests: System → healthchecks extension ────────────────────────────────

describe("Healthcheck GitOps Kind: System Extension", () => {
  let mockService: ReturnType<typeof createMockService>;
  let mockCache: ReturnType<typeof createStubHealthCheckCache>;

  beforeEach(() => {
    mockService = createMockService();
    mockCache = createStubHealthCheckCache();
  });

  function buildExtension() {
    return buildSystemHealthcheckExtension({
      createService: () =>
        ({
          associateSystem: mockService.associateSystem,
          getInheritedFields: mockService.getInheritedFields,
          disassociateSystem: mockService.disassociateSystem,
          getSystemConfigurations: mockService.getSystemConfigurations,
          getSystemAssociations: mockService.getSystemAssociations,
          getConfiguration: mockService.getConfiguration,
        }) as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => createMockCollectorRegistry() as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => mockCache,
    });
  }

  it("creates associations from ref array", async () => {
    const ext = buildExtension();

    // Setup: two healthchecks exist in provenance
    const contextWithRefs: ReconcileContext = {
      ...mockContext,
      resolveEntityRef: async ({ kind, entityName }) => {
        const entries: Record<string, Record<string, string>> = {
          Healthcheck: {
            "db-check": "hc-1",
            "api-check": "hc-2",
          },
        };
        return entries[kind]?.[entityName];
      },
    };

    await ext.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        metadata: { name: "payment-service" },
        spec: {},
      },
      extensionSpec: [
        { ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "db-check" }, degradedThreshold: 3, unhealthyThreshold: 5 },
        { ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "api-check" } },
      ],
      entityId: "sys-123",
      context: contextWithRefs,
    });

    expect(mockService.associateSystem).toHaveBeenCalledTimes(2);
    expect(mockService.associations).toHaveLength(2);
    expect(mockService.associations[0].systemId).toBe("sys-123");
    expect(mockService.associations[0].configurationId).toBe("hc-1");
    expect(mockService.associations[1].configurationId).toBe("hc-2");
    // Regression guard: an association change must invalidate THIS system's
    // cached status (rollup + env keys), else pods serve stale health.
    expect(mockCache.invalidateSystem).toHaveBeenCalledWith("sys-123");
  });

  it("removes stale associations not in spec", async () => {
    const ext = buildExtension();

    // Pre-populate: system has 2 existing associations, spec only wants 1
    mockService.configs.push(
      {
        id: "hc-keep",
        name: "Keep",
        strategyId: "postgres",
        config: {},
        intervalSeconds: 30,
        paused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "hc-remove",
        name: "Remove",
        strategyId: "postgres",
        config: {},
        intervalSeconds: 30,
        paused: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    );
    mockService.associations.push(
      { systemId: "sys-123", configurationId: "hc-keep", enabled: true },
      { systemId: "sys-123", configurationId: "hc-remove", enabled: true },
    );

    const contextWithRefs: ReconcileContext = {
      ...mockContext,
      resolveEntityRef: async ({ kind, entityName }) => {
        const entries: Record<string, Record<string, string>> = {
          Healthcheck: { "keep-check": "hc-keep" },
        };
        return entries[kind]?.[entityName];
      },
    };

    await ext.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        metadata: { name: "my-system" },
        spec: {},
      },
      extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "keep-check" } }],
      entityId: "sys-123",
      context: contextWithRefs,
    });

    expect(mockService.disassociateSystem).toHaveBeenCalledTimes(1);
    expect(mockService.disassociateSystem).toHaveBeenCalledWith(
      "sys-123",
      "hc-remove",
      expect.anything(),
    );
  });

  it("errors on unresolvable healthcheck ref", async () => {
    const ext = buildExtension();

    const contextEmpty: ReconcileContext = {
      ...mockContext,
      resolveEntityRef: async () => undefined,
    };

    await expect(
      ext.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "System",
          metadata: { name: "my-system" },
          spec: {},
        },
        extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "nonexistent-check" } }],
        entityId: "sys-123",
        context: contextEmpty,
      }),
    ).rejects.toThrow(/Cannot resolve Healthcheck ref "nonexistent-check"/);
  });

  it("passes a fully-defaulted notificationPolicy through when partial fields are supplied", async () => {
    const ext = buildExtension();

    const contextWithRefs: ReconcileContext = {
      ...mockContext,
      resolveEntityRef: async ({ kind, entityName }) =>
        kind === "Healthcheck" && entityName === "db-check" ? "hc-1" : undefined,
    };

    await ext.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        metadata: { name: "payment-service" },
        spec: {},
      },
      extensionSpec: [
        {
          ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "db-check" },
          // Operator sets the one surviving policy field; everything else
          // should default in via the schema parse. Flapping thresholds are
          // no longer part of the policy — they live on the trigger config.
          notificationPolicy: {
            suppressDeEscalations: true,
          },
        },
      ],
      entityId: "sys-123",
      context: contextWithRefs,
    });

    const policy = mockService.associations[0]?.notificationPolicy;
    expect(policy).toBeDefined();
    expect(policy?.suppressDeEscalations).toBe(true);
    expect(Object.keys(policy ?? {})).toEqual(["suppressDeEscalations"]);
  });

  it("omits notificationPolicy entirely when the spec doesn't set it", async () => {
    const ext = buildExtension();

    const contextWithRefs: ReconcileContext = {
      ...mockContext,
      resolveEntityRef: async ({ kind, entityName }) =>
        kind === "Healthcheck" && entityName === "db-check" ? "hc-1" : undefined,
    };

    await ext.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        metadata: { name: "payment-service" },
        spec: {},
      },
      extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "db-check" } }],
      entityId: "sys-123",
      context: contextWithRefs,
    });

    expect(mockService.associations[0]?.notificationPolicy).toBeUndefined();
  });

  it("an empty list unassigns every check, an omitted one changes nothing", async () => {
    mockService.configs.push({
      id: "hc-config-1",
      name: "DB Check",
      strategyId: "test.strategy",
      config: {},
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const ext = buildExtension();
    const sync = (extensionSpec: Parameters<typeof ext.reconcile>[0]["extensionSpec"]) =>
      ext.reconcile({
        entity: {
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "System",
          metadata: { name: "my-system" },
          spec: {},
        },
        extensionSpec,
        entityId: "sys-123",
        context: { ...mockContext, resolveEntityRef: async () => "hc-config-1" },
      });

    await sync([{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "db-check" } }]);
    await sync(undefined);
    expect(mockService.associations).toHaveLength(1);

    await sync([]);
    expect(mockService.associations).toEqual([]);
  });
});

// ─── Tests: Secret template resolution in healthcheck configs ──────────────

describe("Healthcheck GitOps: Secret template resolution", () => {
  it("collectSecretNames extracts secrets from healthcheck config", async () => {
    const { collectSecretNames } = await import("@checkstack/secrets-common");

    const spec = {
      strategy: "postgres",
      intervalSeconds: 30,
      config: {
        host: "db.internal",
        port: 5432,
        database: "payments",
        user: "monitor",
        password: "${{ secrets.DB_PASS }}",
      },
    };

    const names = collectSecretNames({ value: spec });
    expect(names).toEqual(["DB_PASS"]);
  });

  it("collectSecretNames extracts multiple secrets from config", async () => {
    const { collectSecretNames } = await import("@checkstack/secrets-common");

    const spec = {
      strategy: "postgres",
      intervalSeconds: 30,
      config: {
        host: "db.internal",
        user: "${{ secrets.DB_USER }}",
        password: "${{ secrets.DB_PASS }}",
      },
    };

    const names = collectSecretNames({ value: spec });
    expect(names).toContain("DB_USER");
    expect(names).toContain("DB_PASS");
    expect(names).toHaveLength(2);
  });

  it("collectSecretNames handles inline interpolation in config values", async () => {
    const { collectSecretNames } = await import("@checkstack/secrets-common");

    const spec = {
      strategy: "postgres",
      intervalSeconds: 30,
      config: {
        connectionString:
          "postgres://${{ secrets.DB_USER }}:${{ secrets.DB_PASS }}@host/db",
      },
    };

    const names = collectSecretNames({ value: spec });
    expect(names).toContain("DB_USER");
    expect(names).toContain("DB_PASS");
  });

  it("SECRET_TEMPLATE_REGEX correctly identifies templates in healthcheck config values", async () => {
    const { SECRET_TEMPLATE_REGEX } = await import("@checkstack/secrets-common");

    const configValues = [
      { input: "${{ secrets.DB_PASS }}", expectedSecrets: ["DB_PASS"] },
      { input: "db-${{ secrets.ENV }}.internal", expectedSecrets: ["ENV"] },
      {
        input:
          "postgres://${{ secrets.DB_USER }}:${{ secrets.DB_PASS }}@host/db",
        expectedSecrets: ["DB_USER", "DB_PASS"],
      },
      { input: "plain-value", expectedSecrets: [] },
    ];

    for (const { input, expectedSecrets } of configValues) {
      const found: string[] = [];
      SECRET_TEMPLATE_REGEX.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = SECRET_TEMPLATE_REGEX.exec(input)) !== null) {
        found.push(match[1]);
      }
      expect(found).toEqual(expectedSecrets);
    }
  });

  it("template replacement produces expected resolved config", () => {
    // Simulates what the reconciler does: replace ${{ secrets.X }} with values
    const secrets: Record<string, string> = {
      DB_PASS: "production-password-123",
      ENV: "production",
    };

    const rawConfig: Record<string, string> = {
      host: "db-${{ secrets.ENV }}.internal",
      password: "${{ secrets.DB_PASS }}",
    };

    const resolvedConfig: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawConfig)) {
      resolvedConfig[key] = value.replaceAll(
        /\$\{\{\s*secrets\.([a-zA-Z0-9_-]+)\s*\}\}/g,
        (_match, secretName: string) => secrets[secretName] ?? _match,
      );
    }

    expect(resolvedConfig.host).toBe("db-production.internal");
    expect(resolvedConfig.password).toBe("production-password-123");
  });
});

// ─── Tests: check-level assignment defaults ────────────────────────────────

describe("GitOps: check-level assignment defaults", () => {
  const ref = { apiVersion: "checkstack.dev/v1", kind: "Healthcheck" as const, name: "db-check" };

  it("an omitted setting follows the check's defaults", () => {
    expect(gitOpsInheritedFields({ entry: { ref }, previouslyInherited: undefined })).toEqual([
      "thresholds",
      "recovery",
      "locations",
      "environments",
      "notifications",
      "retention",
    ]);
  });

  it("a named setting is an override; recovery null counts as named", () => {
    expect(
      gitOpsInheritedFields({
        entry: {
          ref,
          unhealthyThreshold: 4,
          recoverySeconds: null,
          includeLocal: false,
          notificationPolicy: { suppressDeEscalations: true },
        },
        previouslyInherited: undefined,
      }),
    ).toEqual(["environments", "retention"]);
  });

  it("keeps a retention override an existing assignment has (set on the system page)", () => {
    expect(
      gitOpsInheritedFields({ entry: { ref }, previouslyInherited: ["thresholds"] }),
    ).not.toContain("retention");
    expect(
      gitOpsInheritedFields({ entry: { ref }, previouslyInherited: ["retention"] }),
    ).toContain("retention");
  });

  it("the System extension passes the omitted settings as inherit and leaves recovery unset", async () => {
    const service = createMockService();
    const ext = buildSystemHealthcheckExtension({
      createService: () =>
        ({
          associateSystem: service.associateSystem,
          getInheritedFields: service.getInheritedFields,
          disassociateSystem: service.disassociateSystem,
          getSystemConfigurations: service.getSystemConfigurations,
          getSystemAssociations: service.getSystemAssociations,
          getConfiguration: service.getConfiguration,
        }) as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => createMockCollectorRegistry() as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => createStubHealthCheckCache(),
    });
    await ext.reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "System",
        metadata: { name: "payment-service" },
        spec: {},
      },
      extensionSpec: [{ ref, degradedThreshold: 2 }],
      entityId: "sys-1",
      context: { ...mockContext, resolveEntityRef: async () => "hc-1" },
    });
    expect(service.associations[0]?.inherit).toEqual([
      "recovery",
      "locations",
      "environments",
      "notifications",
      "retention",
    ]);
    expect(service.associations[0]?.recoverySeconds).toBeUndefined();
  });

  function buildKindWith(service: ReturnType<typeof createMockService>) {
    return buildHealthcheckKind({
      createService: () => service as never,
      getHealthCheckRegistry: () => createMockHealthCheckRegistry() as never,
      getCollectorRegistry: () => createMockCollectorRegistry() as never,
      getQueueManager: () => emptyReconcileQueueManager(),
      getDb: () => emptyReconcileDbStub(),
      getCatalogClient: () => emptyCatalogClient(),
      getCache: () => createStubHealthCheckCache(),
    });
  }

  const postgresConfig = {
    host: "db.internal",
    port: 5432,
    database: "payments",
    user: "monitor",
    password: "secret",
  };

  it("creates a check with its assignment defaults (schema defaults applied)", async () => {
    const service = createMockService();
    await buildKindWith(service).reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "db-check" },
        spec: {
          strategy: "postgres",
          intervalSeconds: 30,
          config: postgresConfig,
          assignmentDefaults: {
            recoverySeconds: 300,
            stateThresholds: { mode: "consecutive", degraded: {}, unhealthy: { minFailureCount: 4 } },
          },
        },
      },
      context: mockContext,
    });
    expect(service.createConfiguration.mock.calls[0]?.[0].assignmentDefaults).toEqual({
      recoverySeconds: 300,
      stateThresholds: {
        mode: "consecutive",
        degraded: { minFailureCount: 2 },
        unhealthy: { minFailureCount: 4 },
      },
    });
  });

  it("an update without collectors or defaults clears them (declarative)", async () => {
    const service = createMockService();
    service.configs.push({
      id: "hc-existing",
      name: "db-check",
      strategyId: "postgres",
      config: {},
      intervalSeconds: 60,
      paused: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await buildKindWith(service).reconcile({
      entity: {
        apiVersion: CHECKSTACK_API_VERSION,
        kind: "Healthcheck",
        metadata: { name: "db-check" },
        spec: { strategy: "postgres", intervalSeconds: 60, config: postgresConfig },
      },
      existingEntityId: "hc-existing",
      context: mockContext,
    });
    expect(service.updateConfiguration.mock.calls[0]?.[1].assignmentDefaults).toEqual({});
    expect(service.updateConfiguration.mock.calls[0]?.[1].collectors).toEqual([]);
  });
});
