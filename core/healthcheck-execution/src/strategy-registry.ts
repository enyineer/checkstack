import type { PluginMetadata } from "@checkstack/common";
import {
  createOwnedRegistry,
  assertNoSecretTemplatableConflict,
  validateSecretIds,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import type {
  HealthCheckRegistry,
  HealthCheckStrategy,
  RegisteredStrategy,
} from "@checkstack/healthcheck-backend-api";

/**
 * The health-check plugin's registry of every strategy, keyed by
 * `<ownerPluginId>.<strategyId>`. Built on `createOwnedRegistry`, so a duplicate
 * id throws (naming both plugins) and an uninstalled plugin's strategies leave
 * through the generic owned-registry roster: the host has no health-check
 * special case.
 *
 * Implements the read side ({@link HealthCheckRegistry}) handed to other plugins
 * through `healthcheckServices.healthCheckRegistry`. Contribution goes through
 * `healthCheckStrategyExtensionPoint` only.
 */
export class StrategyRegistry implements HealthCheckRegistry {
  private readonly registry = createOwnedRegistry<HealthCheckStrategy>({
    name: "healthcheck.strategy",
    idMode: "prefix",
    validate: ({ definition, id }) => {
      // Load-time guard: secret + templatable on one field is a config error
      // (the two are resolved in separate ordered passes).
      assertNoSecretTemplatableConflict({
        schema: definition.config.schema,
        schemaName: `strategy:${id}`,
      });
      // Load-time guard: every x-secret field must carry a stable, unique
      // x-secret-id (secret({ id })), or its extracted secret would mis-key/orphan.
      validateSecretIds({
        schema: definition.config.schema,
        label: `strategy:${id}`,
      });
      enforceConfigBounds({
        label: `strategy:${id}`,
        schema: definition.config.schema,
      });
    },
  });

  /**
   * Register a strategy for its owning plugin. The strategy ID is stored as
   * `ownerPluginId.strategyId`. The returned handle withdraws it again.
   */
  register({
    strategy,
    owner,
  }: {
    strategy: HealthCheckStrategy;
    owner: PluginMetadata;
  }): { dispose(): void } {
    const entry = this.registry.register({ owner, definition: strategy });
    return {
      dispose: () => {
        this.registry.unregister({ id: entry.id });
      },
    };
  }

  /** Remove every strategy a plugin registered (tests; uninstall uses the roster). */
  unregisterByOwner({ pluginId }: { pluginId: string }): string[] {
    return this.registry.unregisterByOwner({ pluginId });
  }

  getStrategy(qualifiedId: string): HealthCheckStrategy | undefined {
    return this.registry.get(qualifiedId);
  }

  getStrategies(): HealthCheckStrategy[] {
    return this.registry.list();
  }

  /** The owner plugin id of a strategy. */
  getOwnerPluginId(qualifiedId: string): string | undefined {
    return this.registry.getEntry(qualifiedId)?.ownerPluginId;
  }

  /** Every strategy with its metadata, in registration order. */
  getStrategiesWithMeta(): RegisteredStrategy[] {
    return this.registry.entries().map((entry) => ({
      strategy: entry.definition,
      ownerPluginId: entry.ownerPluginId,
      qualifiedId: entry.id,
    }));
  }
}
