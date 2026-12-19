import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { call } from "@orpc/server";
import { Versioned } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { HealthCheckConfiguration } from "@checkstack/healthcheck-common";
import { createHealthCheckRouter } from "./router";
import { createStubHealthCheckCache } from "./cache-test-stub";

/**
 * Regression: a configuration whose `strategyId` is not registered (the real id
 * is `healthcheck-tcp.tcp`, `healthcheck-tcp` is a typo) used to be ACCEPTED,
 * scheduled, and then never ran - the system stayed `unknown` forever. Every
 * write entry point of the RPC router must refuse it with BAD_REQUEST BEFORE
 * anything is stored. The service stub throws on any write, so a rejection that
 * happens after the write would fail these tests.
 *
 * GitOps (`healthcheck-gitops-kinds.test.ts`) and the AI tools (which end in
 * `createAndAssign` / `updateConfiguration`) reach the same
 * `config-mutations.ts` guard.
 */

const REAL = "healthcheck-tcp.tcp";
const TYPO = "healthcheck-tcp";
const STORED_ID = "11111111-1111-4111-8111-111111111111";
const SYSTEM_ID = "33333333-3333-4333-8333-333333333333";

const strategy = {
  id: "tcp",
  config: new Versioned({
    version: 1,
    schema: z.object({ host: z.string() }).strict(),
  }),
};

function setup({ storedStrategyId = REAL }: { storedStrategyId?: string } = {}) {
  const writes: string[] = [];
  const now = new Date("2026-01-01T00:00:00Z");
  const stored: HealthCheckConfiguration = {
    id: STORED_ID,
    name: "stored",
    strategyId: storedStrategyId,
    config: { host: "a" },
    intervalSeconds: 10,
    paused: false,
    createdAt: now,
    updatedAt: now,
  };
  const service = {
    createConfiguration: async () => {
      writes.push("createConfiguration");
      throw new Error("must not be reached");
    },
    createAndAssign: async () => {
      writes.push("createAndAssign");
      throw new Error("must not be reached");
    },
    updateConfigurationDetailed: async () => {
      writes.push("updateConfigurationDetailed");
      return {
        configuration: stored,
        propagation: { rewrites: [] },
      };
    },
    getConfiguration: async () => stored,
    redactConfiguration: (config: HealthCheckConfiguration) => config,
    getAssignedSystemIds: async () => [],
    // Blank-keeps-secret restore: identity is enough for secret-free configs.
    restoreSecretsForValidation: async ({
      config,
      collectors,
    }: {
      config: Record<string, unknown>;
      collectors: unknown;
    }) => ({ config, collectors }),
  };
  const registry = {
    getStrategy: (id: string) => (id === REAL ? strategy : undefined),
    getStrategiesWithMeta: () => [
      { strategy, qualifiedId: REAL, ownerPluginId: "healthcheck-tcp" },
    ],
  };
  const collectorRegistry = {
    getCollector: () => undefined,
    getCollectors: () => [],
  };
  const noop = () => {};
  const router = createHealthCheckRouter({
    database: {
      insert: () => ({ values: async () => {} }),
      select: () => ({
        from: () => ({
          innerJoin: () => ({ where: () => Promise.resolve([]) }),
          groupBy: () => Promise.resolve([]),
        }),
      }),
    } as never,
    service: service as never,
    registry: registry as never,
    collectorRegistry: collectorRegistry as never,
    getEmitHook: () => undefined,
    cache: createStubHealthCheckCache({}),
    settings: { get: async () => undefined, set: async () => {} } as never,
    catalogClient: { resolveSystemEnvironments: async () => [] } as never,
    maintenanceClient: {} as never,
    logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
  });
  const context = createMockRpcContext({
    user: { type: "service", pluginId: "test", accessRules: ["*"] } as never,
    queueManager: {
      getQueue: () => ({
        scheduleRecurring: async () => "job",
        listRecurringJobs: async () => [],
        getRecurringJobDetails: async () => undefined,
        cancelRecurring: async () => {},
      }),
    } as never,
  });
  return { router, context, writes };
}

const draft = (strategyId: string) => ({
  name: "TCP",
  strategyId,
  config: { host: "example.test" },
  intervalSeconds: 10,
});

describe("unknown strategy id is refused by every router write", () => {
  it("createConfiguration", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(router.createConfiguration, draft(TYPO), { context }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining(`"${TYPO}"`),
    });
    expect(writes).toEqual([]);
  });

  it("createAndAssign", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.createAndAssign,
        { configuration: draft(TYPO), systemId: SYSTEM_ID },
        { context },
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining(`Available: ${REAL}`),
    });
    expect(writes).toEqual([]);
  });

  it("updateConfiguration, when the edit switches to an unknown strategy", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.updateConfiguration,
        { id: STORED_ID, body: { strategyId: TYPO } },
        { context },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });

  it("rejects an unknown collector id on create", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.createConfiguration,
        {
          ...draft(REAL),
          collectors: [{ id: "c1", collectorId: "nope.collector", config: {} }],
        },
        { context },
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining('Unknown collector "nope.collector"'),
    });
    expect(writes).toEqual([]);
  });

  it("rejects a strategy config that violates the strategy schema on create", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.createConfiguration,
        { ...draft(REAL), config: { host: "a", bogus: 1 } },
        { context },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });
});

describe("a stored check whose strategy is gone can still be maintained", () => {
  it("renaming it (strategy unchanged) is not blocked", async () => {
    const { router, context, writes } = setup({ storedStrategyId: "removed.plugin" });
    await call(
      router.updateConfiguration,
      { id: STORED_ID, body: { name: "renamed", strategyId: "removed.plugin" } },
      { context },
    );
    expect(writes).toEqual(["updateConfigurationDetailed"]);
  });
});

describe("strategy config unknown fields are refused on UPDATE too (rc.11 silently dropped them)", () => {
  it("updateConfiguration rejects an unknown strategy config key", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.updateConfiguration,
        { id: STORED_ID, body: { config: { host: "a", bogus: 1 } } },
        { context },
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("bogus"),
    });
    expect(writes).toEqual([]);
  });

  it("updateConfiguration rejects a wrong-typed strategy config value", async () => {
    const { router, context, writes } = setup();
    await expect(
      call(
        router.updateConfiguration,
        { id: STORED_ID, body: { config: { host: 5 } } },
        { context },
      ),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(writes).toEqual([]);
  });

  it("updateConfiguration accepts a valid strategy config", async () => {
    const { router, context, writes } = setup();
    await call(
      router.updateConfiguration,
      { id: STORED_ID, body: { config: { host: "b" } } },
      { context },
    );
    expect(writes).toEqual(["updateConfigurationDetailed"]);
  });

  it("an edit that touches no config (a rename) still skips config validation", async () => {
    const { router, context, writes } = setup();
    await call(
      router.updateConfiguration,
      { id: STORED_ID, body: { name: "renamed" } },
      { context },
    );
    expect(writes).toEqual(["updateConfigurationDetailed"]);
  });
});
