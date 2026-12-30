import { describe, it, expect } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { Versioned } from "@checkstack/common";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { type ReconcileContext } from "@checkstack/gitops-backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import {
  healthCheckResourceTypes,
  type CreateHealthCheckConfiguration,
  type HealthCheckConfiguration,
  type UpdateHealthCheckConfiguration,
} from "@checkstack/healthcheck-common";
import { createHealthCheckRouter } from "./router";
import {
  buildHealthcheckKind,
  buildSystemHealthcheckExtension,
} from "./healthcheck-gitops-kinds";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Parity guard: a GitOps write must run EXACTLY the side effects the RPC
 * router runs for the same write (both call config-mutations.ts). Each case
 * drives the router and the GitOps kind against identical in-memory fakes and
 * compares the recorded side effects: cache invalidation, job reconcile,
 * rollup recompute (SLO downtimes), the `assignmentChanged` hook (satellite
 * resync), the `healthcheck.config.changed` broadcast and the change log.
 */

const CFG_1 = "11111111-1111-4111-8111-111111111111";
const CFG_2 = "22222222-2222-4222-8222-222222222222";
const SYS_1 = "33333333-3333-4333-8333-333333333333";
const STRATEGY = "test.http";

interface StoredAssignment {
  systemId: string;
  configurationId: string;
  enabled: boolean;
}

/** One isolated world: an in-memory service + recording infrastructure. */
function createWorld({
  configs = [],
  assignments = [],
  rewriteSystemIds = [],
}: {
  configs?: Array<{ id: string; name: string }>;
  assignments?: StoredAssignment[];
  /** Systems a defaults change on update "rewrites" (inheriting assignments). */
  rewriteSystemIds?: string[];
} = {}) {
  const events: string[] = [];
  const now = new Date("2026-01-01T00:00:00Z");
  const store = new Map<string, HealthCheckConfiguration>();
  for (const config of configs) {
    store.set(config.id, {
      id: config.id,
      name: config.name,
      strategyId: STRATEGY,
      config: { url: "https://a.example" },
      intervalSeconds: 60,
      paused: false,
      createdAt: now,
      updatedAt: now,
    });
  }
  const links = [...assignments];
  let nextId = 0;
  const newIds = [CFG_1, CFG_2];

  // The real service runs each write in its own transaction and calls the
  // `inTransaction` hook last; the fake does the same on a stand-in tx.
  type Hook = (args: { tx: never } & Record<string, unknown>) => Promise<void>;
  const fakeTx = { execute: async () => {} } as never;
  const runHook = async (
    options: { inTransaction?: unknown } | undefined,
    args: Record<string, unknown>,
  ) => (options?.inTransaction as Hook | undefined)?.({ tx: fakeTx, ...args });

  const service = {
    createConfiguration: async (
      input: CreateHealthCheckConfiguration,
      options?: { inTransaction?: unknown },
    ) => {
      const id = newIds[nextId++] ?? CFG_2;
      const created: HealthCheckConfiguration = {
        id,
        name: input.name,
        strategyId: input.strategyId,
        config: input.config,
        collectors: input.collectors,
        intervalSeconds: input.intervalSeconds,
        paused: false,
        createdAt: now,
        updatedAt: now,
      };
      store.set(id, created);
      await runHook(options, { id });
      return created;
    },
    getConfiguration: async (id: string) => {
      const config = store.get(id);
      return config ? { ...config } : undefined;
    },
    redactConfiguration: (config: HealthCheckConfiguration) => config,
    // Blank-keeps-secret restore for update validation: identity (no secrets here).
    restoreSecretsForValidation: async ({
      config,
      collectors,
    }: {
      config: Record<string, unknown>;
      collectors: unknown;
    }) => ({ config, collectors }),
    updateConfigurationDetailed: async (
      id: string,
      body: UpdateHealthCheckConfiguration,
      options?: { inTransaction?: unknown },
    ) => {
      const stored = store.get(id);
      if (!stored) return undefined;
      const updated: HealthCheckConfiguration = {
        ...stored,
        ...(body.name === undefined ? {} : { name: body.name }),
        ...(body.config === undefined ? {} : { config: body.config }),
        ...(body.intervalSeconds === undefined
          ? {}
          : { intervalSeconds: body.intervalSeconds }),
      };
      store.set(id, updated);
      await runHook(options, { configuration: updated });
      return {
        configuration: updated,
        propagation: {
          rewrites: rewriteSystemIds.map((systemId) => ({
            systemId,
            enabled: true,
            values: {},
            changedFields: [],
          })),
        },
      };
    },
    pauseConfiguration: async (
      id: string,
      options?: { inTransaction?: unknown },
    ) => {
      const stored = store.get(id);
      if (stored) store.set(id, { ...stored, paused: true });
      await runHook(options, {});
    },
    resumeConfiguration: async (
      id: string,
      options?: { inTransaction?: unknown },
    ) => {
      const stored = store.get(id);
      if (stored) store.set(id, { ...stored, paused: false });
      await runHook(options, {});
    },
    getSystemIdsForConfiguration: async (configurationId: string) =>
      links
        .filter((link) => link.configurationId === configurationId && link.enabled)
        .map((link) => link.systemId),
    deleteConfiguration: async (
      id: string,
      options?: { inTransaction?: unknown },
    ) => {
      store.delete(id);
      for (let i = links.length - 1; i >= 0; i--) {
        if (links[i].configurationId === id) links.splice(i, 1);
      }
      await runHook(options, {});
    },
    getAssignedSystemIds: async (configurationId: string) =>
      links
        .filter((link) => link.configurationId === configurationId)
        .map((link) => link.systemId),
    associateSystem: async (
      props: {
        systemId: string;
        configurationId: string;
        enabled?: boolean;
      },
      options?: { inTransaction?: unknown },
    ) => {
      const existing = links.find(
        (link) =>
          link.systemId === props.systemId &&
          link.configurationId === props.configurationId,
      );
      if (existing) existing.enabled = props.enabled ?? existing.enabled;
      else
        links.push({
          systemId: props.systemId,
          configurationId: props.configurationId,
          enabled: props.enabled ?? true,
        });
      await runHook(options, {});
      return { enabled: props.enabled ?? existing?.enabled ?? true };
    },
    disassociateSystem: async (
      systemId: string,
      configurationId: string,
      options?: { inTransaction?: unknown },
    ) => {
      const index = links.findIndex(
        (link) =>
          link.systemId === systemId && link.configurationId === configurationId,
      );
      if (index >= 0) links.splice(index, 1);
      await runHook(options, {});
    },
    getSystemAssociations: async (systemId: string, _executor?: unknown) =>
      links
        .filter((link) => link.systemId === systemId)
        .map((link) => ({
          configurationId: link.configurationId,
          enabled: link.enabled,
        })),
    getSystemConfigurations: async (systemId: string) =>
      links
        .filter((link) => link.systemId === systemId)
        .flatMap((link) => {
          const config = store.get(link.configurationId);
          return config ? [config] : [];
        }),
    getInheritedFields: async () => undefined,
  };

  const strategy = {
    id: "http",
    config: new Versioned({
      version: 1,
      schema: z.object({ url: z.string() }),
    }),
  };
  const registry = {
    getStrategy: (id: string) => (id === STRATEGY ? strategy : undefined),
    getStrategiesWithMeta: () => [
      { strategy, qualifiedId: STRATEGY, ownerPluginId: "test" },
    ],
  };
  const collectorRegistry = {
    getCollector: () => undefined,
    getCollectors: () => [],
  };

  // The change log + the system-scoped job reconcile run on this db.
  const database = {
    insert: () => ({
      values: async (values: { action?: string; systemId?: string | null }) => {
        events.push(
          `changelog:${values.action}${values.systemId ? `@${values.systemId}` : ""}`,
        );
      },
    }),
    select: () => ({
      from: () => ({
        innerJoin: () => ({ where: () => Promise.resolve([]) }),
        groupBy: () => Promise.resolve([]),
      }),
    }),
  };
  const queueManager = {
    getQueue: () => {
      events.push("jobs:reconcile");
      return {
        scheduleRecurring: async () => "job",
        listRecurringJobs: async () => [],
        getRecurringJobDetails: async () => undefined,
        cancelRecurring: async () => {},
      };
    },
  };
  const cache = createStubHealthCheckCache({
    invalidateSystem: async (systemId: string) => {
      events.push(`cache:invalidate@${systemId}`);
    },
    invalidateAllSystems: async () => {
      events.push("cache:invalidateAll");
      return 0;
    },
  });
  const emitHook = async ({
    hook,
    payload,
  }: {
    hook: { id: string };
    payload: unknown;
  }) => {
    events.push(`hook:${hook.id}:${JSON.stringify(payload)}`);
  };
  const signalService = {
    broadcast: async ({
      signal,
      payload,
    }: {
      signal: { id: string };
      payload: unknown;
    }) => {
      events.push(`broadcast:${signal.id}:${JSON.stringify(payload)}`);
    },
  };
  const recomputeSystemRollupHealth = async (systemId: string) => {
    events.push(`rollup:${systemId}`);
  };
  const logger = {
    debug: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
  };
  const catalogClient = { resolveSystemEnvironments: async () => [] };

  const router = createHealthCheckRouter({
    database: database as never,
    service: service as never,
    registry: registry as never,
    collectorRegistry: collectorRegistry as never,
    getEmitHook: () => emitHook as never,
    cache,
    settings: { get: async () => undefined, set: async () => {} } as never,
    catalogClient: catalogClient as never,
    maintenanceClient: {} as never,
    logger: logger as never,
    signalService: signalService as never,
    recomputeSystemRollupHealth,
  });
  const rpcContext = createMockRpcContext({
    user: {
      type: "service",
      pluginId: "test",
      accessRules: ["*"],
    } as never,
    queueManager: queueManager as never,
  });

  const gitopsDeps = {
    createService: () => service as never,
    getHealthCheckRegistry: () => registry as never,
    getCollectorRegistry: () => collectorRegistry as never,
    getQueueManager: () => queueManager as never,
    getDb: () => database as never,
    getCatalogClient: () => catalogClient as never,
    getCache: () => cache,
    getEmitHook: () => emitHook as never,
    getSignalService: () => signalService as never,
    recomputeSystemRollupHealth,
  };
  const reconcileContext: ReconcileContext = {
    logger,
    resolveEntityRef: async ({ entityName }) =>
      entityName === "check-1" ? CFG_1 : entityName === "check-2" ? CFG_2 : undefined,
    resolveSecretsBySchema: async <T>(params: { value: T }) => ({
      resolved: params.value,
      warnings: [],
    }),
  };

  return {
    events,
    router,
    rpcContext,
    kind: buildHealthcheckKind(gitopsDeps),
    systemExtension: buildSystemHealthcheckExtension(gitopsDeps),
    reconcileContext,
  };
}

const healthcheckEntity = (spec: { intervalSeconds: number }) => ({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Healthcheck",
  metadata: { name: "check-1", title: "Check 1" },
  spec: {
    strategy: STRATEGY,
    intervalSeconds: spec.intervalSeconds,
    config: { url: "https://a.example" },
  },
});

const systemEntity = {
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  metadata: { name: "payments" },
  spec: {},
};

describe("GitOps <-> router parity (config-mutations.ts)", () => {
  it("create: same cache invalidation, broadcast and change log", async () => {
    const api = createWorld();
    await call(
      api.router.createConfiguration,
      {
        name: "Check 1",
        strategyId: STRATEGY,
        config: { url: "https://a.example" },
        intervalSeconds: 60,
      },
      { context: api.rpcContext },
    );

    const gitops = createWorld();
    await gitops.kind.reconcile({
      entity: healthcheckEntity({ intervalSeconds: 60 }),
      context: gitops.reconcileContext,
    });

    expect(api.events).toContain("cache:invalidateAll");
    // Both paths announce the creation on the generic lifecycle hook.
    expect(api.events).toContain(
      `hook:core.resource.created:${JSON.stringify({ resourceType: healthCheckResourceTypes.configuration, ids: [CFG_1] })}`,
    );
    expect(gitops.events).toEqual(api.events);
  });

  it("update with rewritten inheriting assignments: same per-system side effects", async () => {
    const setup = {
      configs: [{ id: CFG_1, name: "Check 1" }],
      assignments: [{ systemId: SYS_1, configurationId: CFG_1, enabled: true }],
      rewriteSystemIds: [SYS_1],
    };
    const api = createWorld(setup);
    await call(
      api.router.updateConfiguration,
      {
        id: CFG_1,
        body: {
          name: "Check 1",
          strategyId: STRATEGY,
          config: { url: "https://a.example" },
          intervalSeconds: 30,
          assignmentDefaults: {},
        },
      },
      { context: api.rpcContext },
    );

    const gitops = createWorld(setup);
    await gitops.kind.reconcile({
      entity: healthcheckEntity({ intervalSeconds: 30 }),
      existingEntityId: CFG_1,
      context: gitops.reconcileContext,
    });

    // The rewrite of SYS_1 runs the full assignment side effects.
    expect(api.events).toContain(`rollup:${SYS_1}`);
    expect(api.events).toContain(
      `hook:healthcheck.assignment.changed:${JSON.stringify({ systemId: SYS_1, configurationId: CFG_1 })}`,
    );
    expect(api.events).toContain("jobs:reconcile");
    // The update names what it changed (the interval), not the whole record.
    expect(api.events).toContain(
      `hook:core.resource.updated:${JSON.stringify({ resourceType: healthCheckResourceTypes.configuration, ids: [CFG_1], changedFields: ["intervalSeconds"] })}`,
    );
    expect(gitops.events).toEqual(api.events);
  });

  it("an update that changes nothing announces nothing on the lifecycle hook", async () => {
    const api = createWorld({ configs: [{ id: CFG_1, name: "Check 1" }] });
    await call(
      api.router.updateConfiguration,
      {
        id: CFG_1,
        body: {
          name: "Check 1",
          strategyId: STRATEGY,
          config: { url: "https://a.example" },
          intervalSeconds: 60,
        },
      },
      { context: api.rpcContext },
    );
    expect(api.events.filter((event) => event.startsWith("hook:core.resource."))).toEqual([]);
  });

  it("pause and resume announce an update of the paused flag, once each", async () => {
    const api = createWorld({ configs: [{ id: CFG_1, name: "Check 1" }] });
    const lifecycle = () =>
      api.events.filter((event) => event.startsWith("hook:core.resource."));
    const updated = `hook:core.resource.updated:${JSON.stringify({ resourceType: healthCheckResourceTypes.configuration, ids: [CFG_1], changedFields: ["paused"] })}`;

    await call(api.router.pauseConfiguration, { id: CFG_1 }, { context: api.rpcContext });
    expect(lifecycle()).toEqual([updated]);
    // Already paused: nothing changed.
    await call(api.router.pauseConfiguration, { id: CFG_1 }, { context: api.rpcContext });
    expect(lifecycle()).toEqual([updated]);

    await call(api.router.resumeConfiguration, { id: CFG_1 }, { context: api.rpcContext });
    expect(lifecycle()).toEqual([updated, updated]);
    await call(api.router.resumeConfiguration, { id: CFG_1 }, { context: api.rpcContext });
    expect(lifecycle()).toEqual([updated, updated]);
  });

  it("a delete of a missing configuration announces nothing", async () => {
    const api = createWorld();
    await call(api.router.deleteConfiguration, { id: CFG_1 }, { context: api.rpcContext });
    expect(api.events.filter((event) => event.startsWith("hook:core.resource."))).toEqual([]);
  });

  it("delete: same invalidation, broadcast, rollup recompute and hook for every assigned system", async () => {
    const setup = {
      configs: [{ id: CFG_1, name: "Check 1" }],
      assignments: [{ systemId: SYS_1, configurationId: CFG_1, enabled: true }],
    };
    const api = createWorld(setup);
    await call(api.router.deleteConfiguration, { id: CFG_1 }, {
      context: api.rpcContext,
    });

    const gitops = createWorld(setup);
    const deleteEntity = gitops.kind.delete;
    if (!deleteEntity) throw new Error("the Healthcheck kind must support delete");
    await deleteEntity({
      entityName: "check-1",
      entityId: CFG_1,
      context: gitops.reconcileContext,
    });

    expect(api.events).toContain(`rollup:${SYS_1}`);
    expect(api.events).toContain(
      `hook:healthcheck.assignment.changed:${JSON.stringify({ systemId: SYS_1, configurationId: CFG_1 })}`,
    );
    expect(api.events).toContain(
      `hook:core.resource.deleted:${JSON.stringify({ resourceType: healthCheckResourceTypes.configuration, ids: [CFG_1] })}`,
    );
    expect(gitops.events).toEqual(api.events);
  });

  it("assign: same hook (satellite resync), rollup recompute, job reconcile and broadcast", async () => {
    const setup = { configs: [{ id: CFG_1, name: "check-1" }] };
    const api = createWorld(setup);
    await call(
      api.router.associateSystem,
      { systemId: SYS_1, body: { configurationId: CFG_1, enabled: true } },
      { context: api.rpcContext },
    );

    const gitops = createWorld(setup);
    await gitops.systemExtension.reconcile({
      entity: systemEntity,
      extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "check-1" } }],
      entityId: SYS_1,
      context: gitops.reconcileContext,
    });

    expect(api.events).toEqual([
      // The assignment is part of its configuration: an update of it,
      // recorded inside the write transaction (before the side effects).
      `hook:core.resource.updated:${JSON.stringify({ resourceType: healthCheckResourceTypes.configuration, ids: [CFG_1], changedFields: ["assignments"] })}`,
      `changelog:assigned@${SYS_1}`,
      `cache:invalidate@${SYS_1}`,
      "jobs:reconcile",
      `rollup:${SYS_1}`,
      `hook:healthcheck.assignment.changed:${JSON.stringify({ systemId: SYS_1, configurationId: CFG_1 })}`,
      `broadcast:healthcheck.config.changed:${JSON.stringify({ entity: "assignment", action: "updated", configurationId: CFG_1, systemId: SYS_1 })}`,
    ]);
    expect(gitops.events).toEqual(api.events);
  });

  it("unassign: same hook, rollup recompute, invalidation and broadcast", async () => {
    const setup = {
      configs: [
        { id: CFG_1, name: "check-1" },
        { id: CFG_2, name: "check-2" },
      ],
      assignments: [{ systemId: SYS_1, configurationId: CFG_1, enabled: true }],
    };
    // GitOps replaces check-1 with check-2 on the system: assign + unassign.
    const api = createWorld(setup);
    await call(
      api.router.associateSystem,
      { systemId: SYS_1, body: { configurationId: CFG_2, enabled: true } },
      { context: api.rpcContext },
    );
    await call(
      api.router.disassociateSystem,
      { systemId: SYS_1, configurationId: CFG_1 },
      { context: api.rpcContext },
    );

    const gitops = createWorld(setup);
    await gitops.systemExtension.reconcile({
      entity: systemEntity,
      extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "check-2" } }],
      entityId: SYS_1,
      context: gitops.reconcileContext,
    });

    expect(api.events).toContain(`changelog:unassigned@${SYS_1}`);
    expect(api.events).toContain(
      `hook:healthcheck.assignment.changed:${JSON.stringify({ systemId: SYS_1, configurationId: CFG_1 })}`,
    );
    expect(gitops.events).toEqual(api.events);
  });

  it("a re-applied, unchanged GitOps assignment runs no side effects", async () => {
    const gitops = createWorld({
      configs: [{ id: CFG_1, name: "check-1" }],
      assignments: [{ systemId: SYS_1, configurationId: CFG_1, enabled: true }],
    });
    await gitops.systemExtension.reconcile({
      entity: systemEntity,
      extensionSpec: [{ ref: { apiVersion: "checkstack.dev/v1", kind: "Healthcheck", name: "check-1" } }],
      entityId: SYS_1,
      context: gitops.reconcileContext,
    });
    expect(gitops.events).toEqual([]);
  });
});
