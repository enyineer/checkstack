import {
  versionedConfigOf,
  type ConfigRegistryValidator,
} from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  HealthCheckRegistry,
} from "@checkstack/healthcheck-backend-api";
import {
  healthCheckCollectorRegistry,
  healthCheckStrategyRegistry,
} from "@checkstack/healthcheck-common";

/**
 * The schemas behind the check type and check item configs a health check
 * carries. The assistant reads from them which fields are secrets.
 */
export function createHealthCheckConfigValidators({
  registry,
  collectorRegistry,
  strategyIdOf,
}: {
  registry: Pick<HealthCheckRegistry, "getStrategy" | "getStrategiesWithMeta">;
  collectorRegistry: Pick<CollectorRegistry, "getCollector" | "getCollectors">;
  /** Strategy of a saved check (undefined when it is gone). */
  strategyIdOf: (configurationId: string) => Promise<string | undefined>;
}): ConfigRegistryValidator[] {
  return [
    {
      registry: healthCheckStrategyRegistry,
      schemaOf: ({ typeId }) => registry.getStrategy(typeId)?.config.schema,
      configOf: ({ typeId }) =>
        versionedConfigOf({ config: registry.getStrategy(typeId)?.config }),
      typeIds: () =>
        registry.getStrategiesWithMeta().map(({ qualifiedId }) => qualifiedId),
      typeOfObject: ({ objectId }) => strategyIdOf(objectId),
    },
    {
      registry: healthCheckCollectorRegistry,
      schemaOf: ({ typeId }) =>
        collectorRegistry.getCollector(typeId)?.collector.config.schema,
      configOf: ({ typeId }) =>
        versionedConfigOf({
          config: collectorRegistry.getCollector(typeId)?.collector.config,
        }),
      typeIds: () =>
        collectorRegistry.getCollectors().map(({ qualifiedId }) => qualifiedId),
    },
  ];
}
