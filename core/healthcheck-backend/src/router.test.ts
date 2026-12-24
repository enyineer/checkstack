import { describe, it, expect, mock } from "bun:test";
import { createHealthCheckRouter } from "./router";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import { call } from "@orpc/server";
import { z } from "zod";
import { defineCollectorResult, Versioned } from "@checkstack/common";
import { createStubHealthCheckCache } from "./cache-test-stub";

const passthroughCache = createStubHealthCheckCache();

describe("HealthCheck Router", () => {
  const mockUser = {
    type: "user" as const,
    id: "test-user",
    accessRules: ["*"],
    roles: ["admin"],
  };

  // Create a mock database with the methods used by HealthCheckService
  const createSelectMock = () => {
    const fromResult = Object.assign(Promise.resolve([]), {
      where: mock(() => Promise.resolve([])),
    });
    return {
      from: mock(() => fromResult),
    };
  };

  const mockDb = {
    select: mock(() => createSelectMock()),
    insert: mock(() => ({
      values: mock(() => ({
        returning: mock(() => Promise.resolve([])),
      })),
    })),
    query: {
      healthCheckConfigurations: {
        findFirst: mock(() => Promise.resolve(null)),
      },
    },
  } as unknown;

  const mockRegistry = {
    register: mock(),
    getStrategy: mock(),
    getStrategies: mock(() => []),
    getStrategiesWithMeta: mock(() => []),
  };

  const mockCollectorRegistry = {
    register: mock(),
    getCollector: mock(),
    getCollectors: mock(() => []),
    getCollectorsForPlugin: mock(() => []),
  };

  const mockConfigService = {
    get: mock(async () => undefined),
    set: mock(async () => {}),
    getRedacted: mock(async () => undefined),
  };

  const mockCatalogClient = {
    getSystem: mock(async () => null),
  };

  const mockMaintenanceClient = {
    hasActiveMaintenance: mock(async () => ({ active: false })),
  };

  const mockLogger = {
    debug: mock(() => {}),
    info: mock(() => {}),
    warn: mock(() => {}),
    error: mock(() => {}),
  };

  const router = createHealthCheckRouter({
    database: mockDb as never,
    registry: mockRegistry,
    collectorRegistry: mockCollectorRegistry as never,
    getEmitHook: () => undefined,
    cache: passthroughCache,
    settings: mockConfigService as never,
    catalogClient: mockCatalogClient as never,
    maintenanceClient: mockMaintenanceClient as never,
    logger: mockLogger as never,
  });

  it("getStrategies returns strategies from registry", async () => {
    Object.assign(mockRegistry, {
        getStrategiesWithMeta: mock().mockReturnValue([
          {
            strategy: {
              id: "http",
              label: "HTTP",
              description: "Check HTTP",
              category: "networking",
              connectionIsTheCheck: false,
              example: "a web address",
              config: {
                version: 1,
                schema: z.object({}),
              },
              aggregatedResult: {
                schema: z.object({}),
              },
            },
            qualifiedId: "healthcheck-http.http",
            ownerPluginId: "healthcheck-http",
          },
        ]),
        getStrategies: mock().mockReturnValue([]),
      });
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(router.getStrategies, undefined, { context });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("healthcheck-http.http");
  });

  it("getStrategies appends templates other plugins contributed, with their starting rules", async () => {
    const contributed = {
      id: "preset",
      label: "Preset",
      category: "messaging" as const,
      collectors: [
        {
          collectorId: "healthcheck-http.request",
          config: { url: "http://x/health" },
          assertions: [{ id: "r1", field: "statusCode", operator: "equals" as const, value: 200 }],
        },
      ],
    };
    const contributedTemplates = mock(
      (_args: { strategyId: string; takenIds: string[] }) => [contributed],
    );
    const withTemplates = createHealthCheckRouter({
      database: mockDb as never,
      registry: {
        ...mockRegistry,
        getStrategiesWithMeta: mock().mockReturnValue([
          {
            strategy: {
              id: "http",
              label: "HTTP",
              category: "networking",
              connectionIsTheCheck: false,
              example: "a web address",
              templates: [{ id: "own", label: "Own", collectors: [] }],
              config: { version: 1, schema: z.object({}) },
              aggregatedResult: { schema: z.object({}) },
            },
            qualifiedId: "healthcheck-http.http",
            ownerPluginId: "healthcheck-http",
          },
        ]),
      } as never,
      contributedTemplates,
      collectorRegistry: mockCollectorRegistry as never,
      getEmitHook: () => undefined,
      cache: passthroughCache,
      settings: mockConfigService as never,
      catalogClient: mockCatalogClient as never,
      maintenanceClient: mockMaintenanceClient as never,
      logger: mockLogger as never,
    });
    const context = createMockRpcContext({ user: mockUser });
    const result = await call(withTemplates.getStrategies, undefined, { context });
    expect(contributedTemplates).toHaveBeenCalledWith({
      strategyId: "healthcheck-http.http",
      takenIds: ["own"],
    });
    expect(result[0].templates?.map((template) => template.id)).toEqual(["own", "preset"]);
    // A template with a group of its own is listed under it (BC-54).
    expect(result[0].templates?.[1]).toMatchObject({ category: "messaging", categoryLabel: "Messaging" });
    expect(result[0].templates?.[0]?.category).toBeUndefined();
    expect(result[0].templates?.[1]?.collectors[0]?.assertions).toEqual(contributed.collectors[0]?.assertions);
  });

  it("getStrategies serves the platform-owned category label and the registry metadata without failing the picker", async () => {
    Object.assign(mockRegistry, {
      getStrategiesWithMeta: mock().mockReturnValue([
        {
          strategy: {
            id: "mainframe",
            label: "Mainframe",
            category: "database",
            connectionIsTheCheck: false,
            example: "a web address",
            setupInstructions: "Install the agent first.",
            docsUrl: "https://docs.example.test/mainframe",
            order: 5,
            stability: "beta",
            deprecated: { reason: "Use the gateway strategy." },
            config: { version: 1, schema: z.object({}) },
            aggregatedResult: { schema: z.object({}) },
          },
          qualifiedId: "acme.mainframe",
          ownerPluginId: "acme",
        },
      ]),
    });
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(router.getStrategies, undefined, { context });
    expect(result[0]).toMatchObject({
      id: "acme.mainframe",
      category: "database",
      categoryLabel: "Databases",
      connectionIsTheCheck: false,
      example: "a web address",
      categoryOrder: 1,
      setupInstructions: "Install the agent first.",
      docsUrl: "https://docs.example.test/mainframe",
      order: 5,
      stability: "beta",
      deprecated: { reason: "Use the gateway strategy." },
    });
  });

  it("getCollectors hides a collector whose required strategy capability is not advertised", async () => {
    const collectorOf = (requiresCapabilities?: string[]) => ({
      qualifiedId: "collector-sql.rows",
      collector: {
        id: "rows",
        label: "Rows",
        supportedPlugins: [{ pluginId: "healthcheck-pg" }],
        allowMultiple: false,
        requiresCapabilities,
        config: { version: 1, schema: z.object({}) },
        result: { version: 1, schema: z.object({}) },
        aggregatedResult: { version: 1, schema: z.object({}) },
        resultContract: defineCollectorResult({
          schema: z.object({ rows: z.number() }),
          assertable: { rows: { label: "Rows", symptom: "had an unexpected value", kind: "percent", unit: "%" } },
        }),
      },
      ownerPlugin: { pluginId: "collector-sql" },
    });
    Object.assign(mockCollectorRegistry, {
      getCollectorsForPlugin: mock().mockReturnValue([collectorOf(["sql"]), collectorOf()]),
    });
    const context = createMockRpcContext({ user: mockUser });

    Object.assign(mockRegistry, {
      getStrategy: mock().mockReturnValue({ id: "pg", capabilities: { sql: true } }),
    });
    expect(
      await call(router.getCollectors, { strategyId: "healthcheck-pg.pg" }, { context }),
    ).toHaveLength(2);

    Object.assign(mockRegistry, {
      getStrategy: mock().mockReturnValue({ id: "pg", capabilities: {} }),
    });
    expect(
      await call(router.getCollectors, { strategyId: "healthcheck-pg.pg" }, { context }),
    ).toHaveLength(1);
  });

  it("getConfigurations calls service", async () => {
    const context = createMockRpcContext({
      user: mockUser,
    });

    const result = await call(router.getConfigurations, undefined, { context });
    expect(result).toHaveProperty("configurations");
    expect(Array.isArray(result.configurations)).toBe(true);
  });

  it("getConfiguration returns null for non-existent config", async () => {
    const context = createMockRpcContext({
      user: mockUser,
    });

    const result = await call(
      router.getConfiguration,
      { id: "non-existent" },
      { context },
    );
    expect(result).toBeNull();
  });

  it("getCollectors returns collectors for strategy", async () => {
    const mockCollector = {
      qualifiedId: "collector-hardware.cpu",
      collector: {
        id: "cpu",
        label: "CPU metrics",
        description: "Collect CPU stats",
        supportedPlugins: [{ pluginId: "healthcheck-ssh" }],
        allowMultiple: false,
        config: { version: 1, schema: z.object({}) },
        result: { version: 1, schema: z.object({}) },
        aggregatedResult: { version: 1, schema: z.object({}) },
        resultContract: defineCollectorResult({
          schema: z.object({ usage: z.number() }),
          assertable: { usage: { label: "CPU usage", symptom: "had an unexpected value", kind: "percent", unit: "%" } },
        }),
      },
      ownerPlugin: { pluginId: "collector-hardware" },
    };

    Object.assign(mockRegistry, {
        getStrategy: mock().mockReturnValue({ id: "healthcheck-ssh" }),
        getStrategies: mock().mockReturnValue([]),
      });
    Object.assign(mockCollectorRegistry, {
        getCollectorsForPlugin: mock().mockReturnValue([mockCollector]),
        getCollector: mock(),
        getCollectors: mock().mockReturnValue([]),
        register: mock(),
      });
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.getCollectors,
      { strategyId: "healthcheck-ssh" },
      { context },
    );
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("collector-hardware.cpu");
    expect(result[0].displayName).toBe("CPU metrics");
    expect(result[0].allowMultiple).toBe(false);
  });

  it("getCollectors returns empty for unknown strategy", async () => {
    Object.assign(mockRegistry, {
        getStrategy: mock().mockReturnValue(undefined),
        getStrategies: mock().mockReturnValue([]),
      });
    const context = createMockRpcContext({ user: mockUser });

    const result = await call(
      router.getCollectors,
      { strategyId: "unknown" },
      { context },
    );
    expect(result).toHaveLength(0);
  });

  describe("validateConfiguration", () => {
    // A strategy whose config requires a URL-typed `url` field. The schema is
    // strict-validated through the migrate-then-validate path, so a wrong type
    // or an unknown key is rejected even though the key may be present.
    const strategyConfigSchema = z.object({ url: z.string().url() });
    const collectorConfigSchema = z.object({ path: z.string().min(1) });

    const registeredStrategy = {
      strategy: {
        id: "http",
        label: "HTTP",
        config: new Versioned({ version: 1, schema: strategyConfigSchema }),
        aggregatedResult: { schema: z.object({}) },
      },
      qualifiedId: "healthcheck-http.http",
      ownerPluginId: "healthcheck-http",
    };
    const registeredCollector = {
      qualifiedId: "collector-file.file",
      collector: {
        label: "File",
        config: new Versioned({ version: 1, schema: collectorConfigSchema }),
        result: { schema: z.object({}) },
        supportedPlugins: [{ pluginId: "healthcheck-http" }],
      },
      ownerPlugin: { id: "collector-file" },
    };

    const validateContext = () => {
      Object.assign(mockRegistry, {
          getStrategiesWithMeta: mock().mockReturnValue([registeredStrategy]),
          getStrategy: mock().mockReturnValue(registeredStrategy.strategy),
          getStrategies: mock().mockReturnValue([]),
        });
      Object.assign(mockCollectorRegistry, {
          getCollectors: mock().mockReturnValue([registeredCollector]),
          getCollector: mock().mockReturnValue(registeredCollector),
          getCollectorsForPlugin: mock().mockReturnValue([registeredCollector]),
          register: mock(),
        });
      return createMockRpcContext({ user: mockUser });
    };

    it("returns valid for a well-formed configuration without persisting", async () => {
      const result = await call(
        router.validateConfiguration,
        {
          name: "ok",
          strategyId: "healthcheck-http.http",
          config: { url: "https://example.test" },
          intervalSeconds: 60,
          collectors: [
            {
              id: "c1",
              collectorId: "collector-file.file",
              config: { path: "/tmp/x" },
            },
          ],
        },
        { context: validateContext() },
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
      // No DB insert ran (the insert mock returns []), proving non-persistence.
    });

    it("rejects an unknown strategy", async () => {
      const result = await call(
        router.validateConfiguration,
        {
          name: "x",
          strategyId: "healthcheck-http.ghost",
          config: { url: "https://example.test" },
          intervalSeconds: 60,
        },
        { context: validateContext() },
      );
      expect(result.valid).toBe(false);
      expect(result.errors[0].path).toEqual(["strategyId"]);
    });

    // Deep-vs-lightweight: `url` IS present (the old presence check passes),
    // but holds the wrong TYPE. Only the strict migrate-then-validate path
    // rejects it.
    it("rejects a deep field/type error a presence check would miss", async () => {
      const result = await call(
        router.validateConfiguration,
        {
          name: "x",
          strategyId: "healthcheck-http.http",
          config: { url: 12345 },
          intervalSeconds: 60,
        },
        { context: validateContext() },
      );
      expect(result.valid).toBe(false);
      expect(result.errors[0].path[0]).toBe("config");
    });

    it("rejects an unknown collector", async () => {
      const result = await call(
        router.validateConfiguration,
        {
          name: "x",
          strategyId: "healthcheck-http.http",
          config: { url: "https://example.test" },
          intervalSeconds: 60,
          collectors: [
            { id: "c1", collectorId: "collector-file.ghost", config: {} },
          ],
        },
        { context: validateContext() },
      );
      expect(result.valid).toBe(false);
      expect(result.errors[0].path).toEqual(["collectors", 0, "collectorId"]);
    });
  });
});

describe("getBulkSystemHealthStatus environment scope", () => {
  const user = {
    type: "user" as const,
    id: "test-user",
    accessRules: ["*"],
    roles: ["admin"],
  };
  const noop = mock(() => {});
  const response = (status: "healthy" | "unhealthy") => ({
    status,
    evaluatedAt: new Date(),
    checkStatuses: [],
  });

  function routerWith(readBulk: ReturnType<typeof mock>) {
    return createHealthCheckRouter({
      database: {} as never,
      registry: {} as never,
      collectorRegistry: {} as never,
      getEmitHook: () => undefined,
      cache: createStubHealthCheckCache({ readBulk: readBulk as never }),
      settings: {} as never,
      catalogClient: {} as never,
      maintenanceClient: {} as never,
      logger: { debug: noop, info: noop, warn: noop, error: noop } as never,
    });
  }

  it("reads the requested environment's slice, not the rollup", async () => {
    const readBulk = mock(
      async (_ids: string[], environmentId?: string | null) => ({
        s1: response(environmentId === "prod" ? "unhealthy" : "healthy"),
      }),
    );
    const router = routerWith(readBulk);
    const context = createMockRpcContext({ user });

    const scoped = await call(
      router.getBulkSystemHealthStatus,
      { systemIds: ["s1"], environmentId: "prod" },
      { context },
    );
    expect(readBulk).toHaveBeenLastCalledWith(["s1"], "prod");
    expect(scoped.statuses.s1?.status).toBe("unhealthy");

    const rollup = await call(
      router.getBulkSystemHealthStatus,
      { systemIds: ["s1"] },
      { context },
    );
    expect(readBulk).toHaveBeenLastCalledWith(["s1"], undefined);
    expect(rollup.statuses.s1?.status).toBe("healthy");
  });
});
