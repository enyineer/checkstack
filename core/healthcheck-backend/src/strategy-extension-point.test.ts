import { testPluginMetadata } from "@checkstack/common";
import { describe, it, expect, mock } from "bun:test";
import { z } from "zod";
import type { PluginMetadata } from "@checkstack/common";
import { Versioned } from "@checkstack/backend-api";
import {
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
  healthCheckTemplateExtensionPoint,
  healthcheckServices,
  VersionedAggregated,
  aggregatedCounter,
  type HealthCheckRegistry,
  type CollectorRegistry,
  type HealthCheckStrategy,
} from "@checkstack/healthcheck-backend-api";
import { registerHealthCheckRegistries } from "./registries";

/**
 * The health-check plugin OWNS the strategy and collector registries: it offers
 * both extension points and provides the registry services. Core hosts none of
 * it. These tests run the plugin's `register` against a fake environment and
 * drive the extension points the way a contributing plugin would.
 */

type PointFactory = (args: { plugin: PluginMetadata }) => unknown;

function bootHealthcheckRegister() {
  const points = new Map<string, PointFactory>();
  const services = new Map<string, unknown>();
  registerHealthCheckRegistries({
    env: {
      registerExtensionPoint: ({ ref, create }) => {
        points.set(ref.id, create as PointFactory);
      },
      registerService: ({ ref, impl }) => {
        services.set(ref.id, impl);
      },
    },
  });
  return { points, services };
}

function strategyOf(id: string): HealthCheckStrategy {
  return {
    id,
    label: "Test Strategy",
    category: "other",
    description: "A test strategy for integration testing",
    config: new Versioned({
      version: 1,
      schema: z.object({
        timeout: z
          .number()
          .min(1)
          .max(600_000)
          .default(30_000)
          .describe("Timeout in milliseconds"),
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
    createClient: mock(async () => ({
      client: { exec: async () => ({}) },
      close: async () => {},
    })),
    mergeResult: mock(() => ({})),
  };
}

describe("health-check strategy and collector extension points", () => {
  it("offers both extension points and provides both registry services", () => {
    const { points, services } = bootHealthcheckRegister();
    expect([...points.keys()].toSorted()).toEqual([
      healthCheckCollectorExtensionPoint.id,
      healthCheckStrategyExtensionPoint.id,
      healthCheckTemplateExtensionPoint.id,
    ]);
    expect(services.has(healthcheckServices.healthCheckRegistry.id)).toBe(true);
    expect(services.has(healthcheckServices.collectorRegistry.id)).toBe(true);
  });

  it("qualifies a contributed strategy with the contributing plugin id", () => {
    const { points, services } = bootHealthcheckRegister();
    const strategy = strategyOf("test-strategy");
    const handle = points.get(healthCheckStrategyExtensionPoint.id)?.({
      plugin: testPluginMetadata({ pluginId: "test-plugin" }),
    }) as { register(strategy: HealthCheckStrategy): { dispose(): void } };
    handle.register(strategy);

    const registry = services.get(
      healthcheckServices.healthCheckRegistry.id,
    ) as HealthCheckRegistry;
    expect(registry.getStrategy("test-plugin.test-strategy")).toBe(strategy);
    expect(registry.getStrategy("test-strategy")).toBeUndefined();
  });

  it("withdraws a strategy through the handle register returned", () => {
    const { points, services } = bootHealthcheckRegister();
    const handle = points.get(healthCheckStrategyExtensionPoint.id)?.({
      plugin: testPluginMetadata({ pluginId: "test-plugin" }),
    }) as { register(strategy: HealthCheckStrategy): { dispose(): void } };
    const registration = handle.register(strategyOf("test-strategy"));
    registration.dispose();

    const registry = services.get(
      healthcheckServices.healthCheckRegistry.id,
    ) as HealthCheckRegistry;
    expect(registry.getStrategy("test-plugin.test-strategy")).toBeUndefined();
  });

  it("exposes the collector registry service", () => {
    const { services } = bootHealthcheckRegister();
    const collectors = services.get(
      healthcheckServices.collectorRegistry.id,
    ) as CollectorRegistry;
    expect(collectors.getCollectors()).toEqual([]);
  });
});
