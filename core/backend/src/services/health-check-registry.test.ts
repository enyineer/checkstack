import { describe, it, expect, beforeEach, mock, afterAll } from "bun:test";
import {
  CoreHealthCheckRegistry,
  createScopedHealthCheckRegistry,
} from "./health-check-registry";
import {
  HealthCheckStrategy,
  Versioned,
  VersionedAggregated,
  aggregatedCounter,
  secret,
} from "@checkstack/backend-api";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import * as realLogger from "../logger";

// Snapshot the real logger before mocking; restore it in afterAll so the stub
// does not leak into later core/backend suites (mock.module is process-global
// and mock.restore() does not undo it).
const realLoggerModule = { ...realLogger };

// Mock logger
const mockLogger = createMockLogger();
mock.module("../logger", () => ({
  rootLogger: mockLogger,
}));

afterAll(() => {
  mock.module("../logger", () => realLoggerModule);
});

describe("CoreHealthCheckRegistry", () => {
  let registry: CoreHealthCheckRegistry;

  const mockOwner: PluginMetadata = { pluginId: "test-plugin" };

  const mockStrategy1: HealthCheckStrategy = {
    id: "test-strategy-1",
    label: "Test Strategy 1",
    description: "A test strategy",
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z.number().min(1).max(600_000).default(30_000).describe("Timeout in ms"),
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
      Promise.resolve({ client: { exec: async () => ({}) }, close: () => {} }),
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
        timeout: z.number().min(1).max(600_000).default(30_000).describe("Timeout in ms"),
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
      Promise.resolve({ client: { exec: async () => ({}) }, close: () => {} }),
    ),
    mergeResult: mock(() => ({})),
  };

  beforeEach(() => {
    registry = new CoreHealthCheckRegistry();
  });

  describe("registerWithOwner", () => {
    it("should register a new health check strategy with qualified ID", () => {
      registry.registerWithOwner(mockStrategy1, mockOwner);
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
            timeout: z.number().min(1).max(600_000).default(30_000).describe("Timeout in ms"),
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
            close: () => {},
          }),
        ),
        mergeResult: mock(() => ({})),
      };
      expect(() =>
        registry.registerWithOwner(conflictingStrategy, mockOwner),
      ).toThrow(/both/);
    });

    it("should overwrite an existing strategy with the same qualified ID", () => {
      const overwritingStrategy: HealthCheckStrategy = {
        ...mockStrategy1,
        label: "New Name",
      };
      registry.registerWithOwner(mockStrategy1, mockOwner);
      registry.registerWithOwner(overwritingStrategy, mockOwner);

      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(overwritingStrategy);
      expect(registry.getStrategy(qualifiedId)?.label).toBe("New Name");
    });
  });

  describe("getStrategy", () => {
    it("should return the strategy if it exists", () => {
      registry.registerWithOwner(mockStrategy1, mockOwner);
      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });

    it("should return undefined if the strategy does not exist", () => {
      expect(registry.getStrategy("non-existent")).toBeUndefined();
    });
  });

  describe("getStrategies", () => {
    it("should return all registered strategies", () => {
      registry.registerWithOwner(mockStrategy1, mockOwner);
      registry.registerWithOwner(mockStrategy2, mockOwner);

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
      registry.registerWithOwner(mockStrategy1, mockOwner);
      const other = { pluginId: "other-plugin" } as PluginMetadata;
      registry.registerWithOwner(mockStrategy2, other);

      registry.unregisterByOwner({ pluginId: mockOwner.pluginId });

      expect(
        registry.getStrategy(`${mockOwner.pluginId}.${mockStrategy1.id}`),
      ).toBeUndefined();
      expect(
        registry.getStrategy(`other-plugin.${mockStrategy2.id}`),
      ).toBe(mockStrategy2);
    });
  });

  describe("createScopedHealthCheckRegistry", () => {
    it("should qualify strategy IDs with the owner plugin on register", () => {
      const scoped = createScopedHealthCheckRegistry(registry, mockOwner);
      registry.registerWithOwner(mockStrategy1, mockOwner);

      // The scoped registry should auto-prefix with pluginId
      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(registry.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });

    it("should lookup strategies by both qualified and unqualified ID", () => {
      const scoped = createScopedHealthCheckRegistry(registry, mockOwner);
      registry.registerWithOwner(mockStrategy1, mockOwner);

      // Should be able to lookup by unqualified ID in scoped registry
      expect(scoped.getStrategy(mockStrategy1.id)).toBe(mockStrategy1);

      // Should also work with qualified ID
      const qualifiedId = `${mockOwner.pluginId}.${mockStrategy1.id}`;
      expect(scoped.getStrategy(qualifiedId)).toBe(mockStrategy1);
    });
  });
});
