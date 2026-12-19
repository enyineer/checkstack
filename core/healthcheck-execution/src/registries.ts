import type { PluginMetadata } from "@checkstack/common";
import type {
  HealthCheckCollectorExtensionPoint,
  HealthCheckStrategyExtensionPoint,
} from "@checkstack/healthcheck-backend-api";
import { StrategyRegistry } from "./strategy-registry";
import { CollectorRegistryStore } from "./collector-registry";

/**
 * The strategy and collector registries with the extension-point handles that
 * fill them. ONE implementation for every host that runs checks: the
 * health-check plugin (which offers the extension points to the platform) and
 * the satellite agent (which loads the same plugins without the platform), so
 * both qualify ids, reject duplicates and withdraw contributions identically.
 */
export function createHealthCheckRegistries(): {
  strategies: StrategyRegistry;
  collectors: CollectorRegistryStore;
  /** The `healthcheck.strategy` handle for ONE contributing plugin. */
  strategyPoint: (args: {
    plugin: PluginMetadata;
  }) => HealthCheckStrategyExtensionPoint;
  /** The `healthcheck.collector` handle for ONE contributing plugin. */
  collectorPoint: (args: {
    plugin: PluginMetadata;
  }) => HealthCheckCollectorExtensionPoint;
} {
  const strategies = new StrategyRegistry();
  const collectors = new CollectorRegistryStore();
  return {
    strategies,
    collectors,
    strategyPoint: ({ plugin }) => ({
      register: (strategy) => strategies.register({ strategy, owner: plugin }),
    }),
    collectorPoint: ({ plugin }) => ({
      register: (collector) =>
        collectors.register({ collector, owner: plugin }),
    }),
  };
}
