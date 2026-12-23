import type { PluginMetadata, TransportClient } from "@checkstack/common";
import {
  createOwnedRegistry,
  assertNoSecretTemplatableConflict,
  validateSecretIds,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import type {
  CollectorRegistry,
  CollectorStrategy,
  RegisteredCollector,
} from "@checkstack/healthcheck-backend-api";

/** What the owned registry stores: the collector with its owner's full metadata. */
interface CollectorContribution {
  /** The collector's local id (the registry qualifies it). */
  id: string;
  collector: CollectorStrategy<TransportClient<unknown, unknown>>;
  ownerPlugin: PluginMetadata;
}

/**
 * The health-check plugin's registry of every collector, keyed by
 * `<ownerPluginId>.<collectorId>`. Built on `createOwnedRegistry`, so a
 * duplicate id throws (naming both plugins) and an uninstalled plugin's
 * collectors leave through the generic owned-registry roster.
 *
 * A collector whose supported strategy plugins are all gone stays registered
 * but is inert: collectors are matched to strategies at read time
 * ({@link CollectorRegistryStore.getCollectorsForPlugin}), so nothing offers it.
 */
export class CollectorRegistryStore implements CollectorRegistry {
  private readonly registry = createOwnedRegistry<CollectorContribution>({
    name: "healthcheck.collector",
    idMode: "prefix",
    validate: ({ definition, id }) => {
      // Load-time guard: a config field must not be both a secret and
      // templatable (they resolve in separate ordered passes). Fail fast on a
      // misconfigured collector rather than silently skipping one pass at run
      // time.
      assertNoSecretTemplatableConflict({
        schema: definition.collector.config.schema,
        schemaName: `collector:${id}`,
      });
      // Load-time guard: every x-secret field must carry a stable, unique
      // x-secret-id (secret({ id })), or its extracted secret would mis-key/orphan.
      validateSecretIds({
        schema: definition.collector.config.schema,
        label: `collector:${id}`,
      });
      enforceConfigBounds({
        label: `collector:${id}`,
        schema: definition.collector.config.schema,
      });
    },
  });

  private toRegistered({
    id,
    definition,
  }: {
    id: string;
    definition: CollectorContribution;
  }): RegisteredCollector {
    return {
      qualifiedId: id,
      collector: definition.collector,
      ownerPlugin: definition.ownerPlugin,
    };
  }

  /**
   * Register a collector for its owning plugin. The returned handle withdraws it
   * again.
   */
  register({
    collector,
    owner,
  }: {
    collector: CollectorStrategy<TransportClient<unknown, unknown>>;
    owner: PluginMetadata;
  }): { dispose(): void } {
    const entry = this.registry.register({
      owner,
      definition: { id: collector.id, collector, ownerPlugin: owner },
    });
    return {
      dispose: () => {
        this.registry.unregister({ id: entry.id, entry });
      },
    };
  }

  /** Remove every collector a plugin registered (tests; uninstall uses the roster). */
  unregisterByOwner({ pluginId }: { pluginId: string }): string[] {
    return this.registry.unregisterByOwner({ pluginId });
  }

  getCollector(id: string): RegisteredCollector | undefined {
    const entry = this.registry.getEntry(id);
    return entry ? this.toRegistered(entry) : undefined;
  }

  getCollectorsForPlugin({
    pluginId,
  }: {
    pluginId: string;
  }): RegisteredCollector[] {
    return this.getCollectors().filter((entry) =>
      entry.collector.supportedPlugins.some((p) => p.pluginId === pluginId),
    );
  }

  getCollectors(): RegisteredCollector[] {
    return this.registry.entries().map((entry) => this.toRegistered(entry));
  }
}
