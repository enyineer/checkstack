import type { PluginMetadata } from "@checkstack/common";
import type {
  HealthCheckCollectorExtensionPoint,
  HealthCheckStrategy,
  HealthCheckStrategyExtensionPoint,
  HealthCheckTemplateExtensionPoint,
  RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";
import { StrategyRegistry, StrategyTemplateStore } from "./strategy-registry";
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
  /** Templates contributed to strategies owned by other plugins. */
  templates: StrategyTemplateStore;
  /** The `healthcheck.template` handle for ONE contributing plugin. */
  templatePoint: (args: {
    plugin: PluginMetadata;
  }) => HealthCheckTemplateExtensionPoint;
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
  const templates = new StrategyTemplateStore();
  return {
    strategies,
    collectors,
    templates,
    templatePoint: ({ plugin }) => ({
      registerTemplates: ({ strategyId, templates: contributed }) =>
        templates.register({ strategyId, templates: contributed, owner: plugin }),
    }),
    strategyPoint: ({ plugin }) => ({
      register: (strategy) =>
        strategies.register({
          // Stored without its type parameters, like a collector below.
          strategy: strategy as unknown as HealthCheckStrategy,
          owner: plugin,
        }),
    }),
    collectorPoint: ({ plugin }) => ({
      register: (collector) =>
        collectors.register({
          // Stored without its type parameters: the executor hands a collector
          // the client and the config its own schemas and transport produced.
          collector: collector as unknown as RegisteredCollector["collector"],
          owner: plugin,
        }),
    }),
  };
}
