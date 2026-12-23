import { pluginMetadata } from "@checkstack/healthcheck-common";
import type { PluginMetadata, TransportClient } from "@checkstack/common";
import { createExtensionPoint } from "@checkstack/backend-api";
import type { AggregatedResultShape } from "./aggregated-result";
import type { CollectorStrategy } from "./collector-strategy";

/**
 * A registered collector with its owning plugin metadata.
 */
export interface RegisteredCollector {
  /** The fully-qualified collector ID (ownerPluginId.collectorId) */
  qualifiedId: string;
  /** The collector strategy */
  collector: CollectorStrategy<TransportClient<unknown, unknown>>;
  /** The plugin that registered this collector */
  ownerPlugin: PluginMetadata;
}

/**
 * Read side of the registered collectors. Contribute a collector with
 * {@link healthCheckCollectorExtensionPoint}, never through this service.
 */
export interface CollectorRegistry {
  /**
   * Get a collector by ID.
   */
  getCollector(id: string): RegisteredCollector | undefined;

  /**
   * Get all collectors that support a specific transport plugin.
   */
  getCollectorsForPlugin({
    pluginId,
  }: {
    pluginId: string;
  }): RegisteredCollector[];

  /**
   * Get all registered collectors.
   */
  getCollectors(): RegisteredCollector[];
}

/**
 * Contribute a collector: `register(collector)`. Its qualified id is
 * `<contributing plugin id>.<collector id>` and is stored in every health check
 * that uses it, so a registered id never changes.
 */
export interface HealthCheckCollectorExtensionPoint {
  /**
   * Contribute a collector. Returns a handle whose `dispose()` withdraws it
   * again.
   */
  register<
    TClient extends TransportClient<unknown, unknown>,
    TConfig,
    TResult,
    TAggregatedFields extends AggregatedResultShape,
  >(
    collector: CollectorStrategy<TClient, TConfig, TResult, TAggregatedFields>,
  ): {
    dispose(): void;
  };
}

/**
 * Register a health-check collector, an extra metric probe that runs inside a
 * check's transport.
 */
export const healthCheckCollectorExtensionPoint =
  createExtensionPoint<HealthCheckCollectorExtensionPoint>({
    plugin: pluginMetadata,
    id: "collector",
    contributions: { register: { ids: "local", boundedConfigs: ["config"] } },
    description:
      "Contribute a collector: an extra metric probe that runs inside a health check's transport.",
    since: "1.0.0",
  });
