import { describe, it, expect, beforeEach, mock } from "bun:test";
import { StrategyRegistry } from "./strategy-registry";
import { Versioned, secret } from "@checkstack/backend-api";
import {
  HealthCheckStrategy,
  VersionedAggregated,
  aggregatedCounter,
} from "@checkstack/healthcheck-backend-api";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";

describe("StrategyRegistry", () => {
  let registry: StrategyRegistry;

  const mockOwner: PluginMetadata = { pluginId: "test-plugin" };

  const mockStrategy1: HealthCheckStrategy = {
    id: "test-strategy-1",
    label: "Test Strategy 1",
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

    it("throws at register time when a field is both secret and templatable", () => {
      const conflictingStrategy: HealthCheckStrategy = {
        id: "conflicting-strategy",
        label: "Conflicting",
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

  describe("dispose", () => {
    it("withdraws only the strategy it registered", () => {
      const handle = registry.register({
        strategy: mockStrategy1,
        owner: mockOwner,
      });
      registry.register({ strategy: mockStrategy2, owner: mockOwner });

      handle.dispose();

      expect(
        registry.getStrategy(`${mockOwner.pluginId}.${mockStrategy1.id}`),
      ).toBeUndefined();
      expect(
        registry.getStrategy(`${mockOwner.pluginId}.${mockStrategy2.id}`),
      ).toBe(mockStrategy2);
    });
  });
});
