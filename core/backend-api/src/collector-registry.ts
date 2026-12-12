import type { PluginMetadata } from "@checkstack/common";
import type { CollectorStrategy } from "./collector-strategy";
import type { TransportClient } from "./transport-client";
import { createExtensionPoint } from "./extension-point";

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
  getCollectorsForPlugin(pluginMetadata: PluginMetadata): RegisteredCollector[];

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
  register(
    collector: CollectorStrategy<TransportClient<unknown, unknown>>,
  ): void;
}

/**
 * Register a health-check collector, an extra metric probe that runs inside a
 * check's transport.
 */
export const healthCheckCollectorExtensionPoint =
  createExtensionPoint<HealthCheckCollectorExtensionPoint>(
    "healthcheck.collector",
  );
