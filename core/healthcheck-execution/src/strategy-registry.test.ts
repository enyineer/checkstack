import { testPluginMetadata, Versioned, secret } from "@checkstack/common";
import { describe, it, expect, beforeEach, mock } from "bun:test";
import { StrategyRegistry, StrategyTemplateStore } from "./strategy-registry";
import {
  HealthCheckStrategy,
  VersionedAggregated,
  aggregatedCounter,
} from "@checkstack/healthcheck-backend-api";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";

describe("StrategyRegistry", () => {
  let registry: StrategyRegistry;

  const mockOwner: PluginMetadata = testPluginMetadata({ pluginId: "test-plugin" });

  const mockStrategy1: HealthCheckStrategy = {
    id: "test-strategy-1",
    label: "Test Strategy 1",
    category: "other",
    connectionIsTheCheck: true,
    example: "a page",
    description: "A test strategy",
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z
          .number()
          .min(1)
          .max(600_000)
          .default(30_000)
          .describe("Timeout in ms"),
      }),
    }),
    result: new Versioned({
      version: 1,
      schema: z.record(z.string(), z.unknown()),
    }),
    aggregatedResult: new VersionedAggregated({
      version: 1,
      fields: { count: aggregatedCounter({}) },
    }),
    createClient: mock(() =>
      Promise.resolve({
        client: { exec: async () => ({}) },
        close: async () => {},
      }),
    ),
    mergeResult: mock(() => ({})),
  };

  const mockStrategy2: HealthCheckStrategy = {
    id: "test-strategy-2",
    label: "Test Strategy 2",
    category: "other",
    connectionIsTheCheck: true,
    example: "a page",
    description: "Another test strategy",
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z
          .number()
          .min(1)
          .max(600_000)
          .default(30_000)
          .describe("Timeout in ms"),
      }),
    }),
    result: new Versioned({
      version: 1,
      schema: z.record(z.string(), z.unknown()),
    }),
    aggregatedResult: new VersionedAggregated({
      version: 1,
      fields: { count: aggregatedCounter({}) },
    }),
    createClient: mock(() =>
      Promise.resolve({
        client: { exec: async () => ({}) },
        close: async () => {},
      }),
    ),
    mergeResult: mock(() => ({})),
  };

  beforeEach(() => {
    registry = new StrategyRegistry();
  });

  describe("register", () => {
    it("should register a new health check strategy with qualified ID", () => {
      registry.register({ strategy: mockStrategy1, owner: mockOwner });
      // Should be stored with qualified ID: ownerPluginId.strategyId
      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });

    it("accepts a group the plugin brings itself", () => {
      const strategy: HealthCheckStrategy = {
        ...mockStrategy1,
        category: "test-plugin.mainframes",
        categoryLabel: "Mainframes",
      };
      registry.register({ strategy, owner: mockOwner });
      expect(registry.getStrategy("test-plugin.test-strategy-1")).toBe(strategy);
    });

    it("refuses a group without a label or in another plugin's namespace", () => {
      expect(() =>
        registry.register({
          strategy: { ...mockStrategy1, category: "test-plugin.mainframes" },
          owner: mockOwner,
        }),
      ).toThrow(/categoryLabel/);
      expect(() =>
        registry.register({
          strategy: {
            ...mockStrategy1,
            category: "other-plugin.mainframes",
            categoryLabel: "Mainframes",
          },
          owner: mockOwner,
        }),
      ).toThrow(/test-plugin/);
    });

    it("throws at register time when a field is both secret and templatable", () => {
      const conflictingStrategy: HealthCheckStrategy = {
        id: "conflicting-strategy",
        label: "Conflicting",
        category: "other",
        connectionIsTheCheck: true,
        example: "a page",
        description: "Has a field that is both secret and templatable",
        config: new Versioned({
          version: 1,
          schema: z.object({
            timeout: z
              .number()
              .min(1)
              .max(600_000)
              .default(30_000)
              .describe("Timeout in ms"),
            token: secret({ "x-templatable": true }),
          }),
        }),
        result: new Versioned({
          version: 1,
          schema: z.record(z.string(), z.unknown()),
        }),
        aggregatedResult: new VersionedAggregated({
          version: 1,
          fields: { count: aggregatedCounter({}) },
        }),
        createClient: mock(() =>
          Promise.resolve({
            client: { exec: async () => ({}) },
            close: async () => {},
          }),
        ),
        mergeResult: mock(() => ({})),
      };
      expect(() =>
        registry.register({ strategy: conflictingStrategy, owner: mockOwner }),
      ).toThrow(/both/);
    });

    it("should throw on a duplicate qualified ID instead of overwriting", () => {
      registry.register({ strategy: mockStrategy1, owner: mockOwner });
      expect(() =>
        registry.register({
          strategy: { ...mockStrategy1, label: "New Name" },
          owner: mockOwner,
        }),
      ).toThrow(/Duplicate healthcheck\.strategy .* registered it twice/);

      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });
  });

  describe("getStrategy", () => {
    it("should return the strategy if it exists", () => {
      registry.register({ strategy: mockStrategy1, owner: mockOwner });
      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });

    it("should return undefined if the strategy does not exist", () => {
      expect(registry.getStrategy("non-existent")).toBeUndefined();
    });
  });

  describe("getStrategies", () => {
    it("should return all registered strategies", () => {
      registry.register({ strategy: mockStrategy1, owner: mockOwner });
      registry.register({ strategy: mockStrategy2, owner: mockOwner });

      const strategies = registry.getStrategies();
      expect(strategies).toHaveLength(2);
      expect(strategies).toContain(mockStrategy1);
      expect(strategies).toContain(mockStrategy2);
    });

    it("should return an empty array if no strategies are registered", () => {
      expect(registry.getStrategies()).toEqual([]);
    });
  });

  describe("unregisterByOwner", () => {
    it("removes only the strategies of the uninstalled plugin", () => {
      registry.register({ strategy: mockStrategy1, owner: mockOwner });
      const other = { pluginId: "other-plugin" } as PluginMetadata;
      registry.register({ strategy: mockStrategy2, owner: other });

      registry.unregisterByOwner({ pluginId: mockOwner.pluginId });

      expect(
        registry.getStrategy(`${mockOwner.pluginId}.${mockStrategy1.id}`),
      ).toBeUndefined();
      expect(registry.getStrategy(`other-plugin.${mockStrategy2.id}`)).toBe(
        mockStrategy2,
      );
    });
  });
});

describe("StrategyTemplateStore", () => {
  const preset = (id: string) => ({ id, label: id, collectors: [{ collectorId: "p.c" }] });

  it("serves contributed templates for the named strategy only, in order", () => {
    const store = new StrategyTemplateStore();
    store.register({ strategyId: "healthcheck-http.http", templates: [preset("es"), preset("rabbit")], owner: { pluginId: "presets" } as never });
    store.register({ strategyId: "healthcheck-tcp.tcp", templates: [preset("other")], owner: { pluginId: "presets" } as never });
    expect(store.templatesFor({ strategyId: "healthcheck-http.http" }).map((t) => t.id)).toEqual(["es", "rabbit"]);
    expect(store.templatesFor({ strategyId: "nobody.none" })).toEqual([]);
  });

  it("skips ids the strategy already has and earlier contributions used", () => {
    const store = new StrategyTemplateStore();
    store.register({ strategyId: "a.a", templates: [preset("x"), preset("y")], owner: { pluginId: "one" } as never });
    store.register({ strategyId: "a.a", templates: [preset("y"), preset("z")], owner: { pluginId: "two" } as never });
    expect(store.templatesFor({ strategyId: "a.a", takenIds: ["x"] }).map((t) => t.id)).toEqual(["y", "z"]);
  });
});
