import { pluginError } from "@checkstack/common/host";
import {
  createOwnedRegistry,
  enforceConfigBounds,
} from "@checkstack/backend-api";
import type { CachePlugin } from "@checkstack/cache-api";

/** What the registry tells its listener (the CacheManager). */
export interface CachePluginRegistryListener {
  /** A backend was registered (also on reinstall of an uninstalled plugin). */
  onRegistered?: (args: { plugin: CachePlugin<unknown> }) => void;
  /** A backend left: its plugin was uninstalled. */
  onRemoved?: (args: {
    plugin: CachePlugin<unknown>;
    ownerPluginId: string;
  }) => void;
}

/**
 * The cache backends registered on this instance. Plugins contribute through
 * `cacheBackendExtensionPoint`; readers go through `CacheManager`. Built on
 * `createOwnedRegistry`: a second backend with the same id throws naming both
 * plugins, and an uninstalled plugin's backend is removed (the manager is told
 * so it can drop the provider it built from it).
 *
 * The id of the active backend is stored, so the built-in ids (`"memory"`, `"redis"`) stay as
 * they are; every other backend is `<pluginId>.<id>`.
 */
export class CachePluginRegistryImpl {
  private readonly listeners = new Set<CachePluginRegistryListener>();

  private readonly plugins = createOwnedRegistry<CachePlugin<unknown>>({
    name: "cache.backend",
    idMode: "legacy",
    validate: ({ definition, owner }) => {
      enforceConfigBounds({
        label: `cache plugin:${definition.id}`,
        schema: definition.config.schema,
      });
      const defaultPlugin = this.plugins
        .list()
        .find((existing) => existing.isDefault === true);
      if (definition.isDefault === true && defaultPlugin) {
        const first = this.plugins.getEntry(defaultPlugin.id)?.ownerPluginId;
        throw pluginError({ code: "CSP314", message: `cache.backend "${definition.id}": plugin '${owner.pluginId}' declares isDefault, ` +
            `but plugin '${first}' already declared "${defaultPlugin.id}" as the default.` });
      }
      if (definition.isDefault === true) {
        // The platform starts a fresh install on the default backend with its
        // schema defaults: every field must have one.
        const parsed = definition.config.safeValidate({});
        if (!parsed.success) {
          throw pluginError({ code: "CSP314", message: `cache.backend "${definition.id}": the default backend must start with an empty config ` +
              `(every field needs a default): ${parsed.error.message}` });
        }
      }
    },
    onRemoved: (entry) => {
      for (const listener of this.listeners) {
        listener.onRemoved?.({
          plugin: entry.definition,
          ownerPluginId: entry.ownerPluginId,
        });
      }
    },
  });

  /** Listen for backends coming and going; returns the unsubscribe. */
  subscribe({
    listener,
  }: {
    listener: CachePluginRegistryListener;
  }): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  register({
    plugin,
    owner,
  }: {
    plugin: CachePlugin<unknown>;
    /** The contributing plugin. */
    owner: { pluginId: string; firstParty?: boolean };
  }): void {
    this.plugins.register({ owner, definition: plugin });
    for (const listener of this.listeners) {
      listener.onRegistered?.({ plugin });
    }
  }

  getPlugin(id: string): CachePlugin<unknown> | undefined {
    return this.plugins.get(id);
  }

  getPlugins(): CachePlugin<unknown>[] {
    return this.plugins.list();
  }

  /** The backend that declared `isDefault`, if one is registered. */
  getDefaultPlugin(): CachePlugin<unknown> | undefined {
    return this.plugins.list().find((plugin) => plugin.isDefault === true);
  }

  /** The plugin that contributed a backend (for error messages). */
  getOwnerPluginId(id: string): string | undefined {
    return this.plugins.getEntry(id)?.ownerPluginId;
  }
}
