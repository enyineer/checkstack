import type { PluginMetadata } from "@checkstack/common";
import {
  HealthCheckRegistry,
  HealthCheckStrategy,
  assertNoSecretTemplatableConflict,
  validateSecretIds,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import { rootLogger } from "../logger";

/**
 * Registered strategy with its fully qualified ID and owner info.
 */
interface RegisteredStrategy {
  strategy: HealthCheckStrategy;
  ownerPlugin: PluginMetadata;
  qualifiedId: string;
}

/**
 * Core implementation of the HealthCheckRegistry storage.
 * This is the global singleton that stores all strategies with fully qualified IDs.
 */
export class CoreHealthCheckRegistry {
  private strategies = new Map<string, RegisteredStrategy>();

  /**
   * Register a strategy with its owning plugin.
   * The strategy ID is stored as: ownerPluginId.strategyId
   */
  registerWithOwner<S extends HealthCheckStrategy>(
    strategy: S,
    ownerPlugin: PluginMetadata,
  ): void {
    const qualifiedId = `${ownerPlugin.pluginId}.${strategy.id}`;
    // Load-time guard: secret + templatable on one field is a config error
    // (the two are resolved in separate ordered passes).
    assertNoSecretTemplatableConflict({
      schema: strategy.config.schema,
      schemaName: `strategy:${qualifiedId}`,
    });
    // Load-time guard: every x-secret field must carry a stable, unique
    // x-secret-id (secret({ id })), or its extracted secret would mis-key/orphan.
    validateSecretIds({
      schema: strategy.config.schema,
      label: `strategy:${qualifiedId}`,
    });
    enforceConfigBounds({ label: `strategy:${qualifiedId}`, schema: strategy.config.schema });
    if (this.strategies.has(qualifiedId)) {
      rootLogger.warn(
        `HealthCheckStrategy '${qualifiedId}' is already registered. Overwriting.`,
      );
    }
    this.strategies.set(qualifiedId, {
      strategy: strategy as HealthCheckStrategy,
      ownerPlugin,
      qualifiedId,
    });
    rootLogger.debug(`✅ Registered HealthCheckStrategy: ${qualifiedId}`);
  }

  /** Remove every strategy an uninstalled plugin registered (by metadata id). */
  unregisterByOwner({ pluginId }: { pluginId: string }): void {
    for (const [id, entry] of this.strategies) {
      if (entry.ownerPlugin.pluginId === pluginId) {
        this.strategies.delete(id);
        rootLogger.debug(
          `🗑️ Unregistered HealthCheckStrategy: ${id} (owner plugin unloaded)`,
        );
      }
    }
  }

  getStrategy(qualifiedId: string) {
    return this.strategies.get(qualifiedId)?.strategy;
  }

  getStrategies() {
    return [...this.strategies.values()].map((r) => r.strategy);
  }

  /**
   * Get the owner plugin ID for a strategy.
   */
  getOwnerPluginId(qualifiedId: string): string | undefined {
    return this.strategies.get(qualifiedId)?.ownerPlugin.pluginId;
  }

  /**
   * Get all registered strategies with their metadata.
   */
  getStrategiesWithMeta(): Array<{
    strategy: HealthCheckStrategy;
    ownerPluginId: string;
    qualifiedId: string;
  }> {
    return [...this.strategies.values()].map((r) => ({
      strategy: r.strategy,
      ownerPluginId: r.ownerPlugin.pluginId,
      qualifiedId: r.qualifiedId,
    }));
  }
}

/**
 * Creates the read-only HealthCheckRegistry service handed to plugins. Lookups
 * accept a qualified id, or an id relative to the asking plugin.
 */
export function createScopedHealthCheckRegistry(
  globalRegistry: CoreHealthCheckRegistry,
  ownerPlugin: PluginMetadata,
): HealthCheckRegistry {
  return {
    getStrategy(id: string) {
      // Support both qualified and unqualified lookups
      return (
        globalRegistry.getStrategy(id) ||
        globalRegistry.getStrategy(`${ownerPlugin.pluginId}.${id}`)
      );
    },
    getStrategies() {
      return globalRegistry.getStrategies();
    },
    getStrategiesWithMeta() {
      return globalRegistry.getStrategiesWithMeta();
    },
  };
}
