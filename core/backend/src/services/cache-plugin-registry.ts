import { enforceConfigBounds } from "@checkstack/backend-api";
import type { CachePlugin } from "@checkstack/cache-api";

/**
 * The cache backends registered on this instance. Plugins contribute through
 * `cacheBackendExtensionPoint`; readers go through `CacheManager`.
 */
export class CachePluginRegistryImpl {
  private plugins = new Map<string, CachePlugin<unknown>>();

  register(plugin: CachePlugin<unknown>): void {
    enforceConfigBounds({
      label: `cache plugin:${plugin.id}`,
      schema: plugin.config.schema,
    });
    this.plugins.set(plugin.id, plugin);
  }

  getPlugin(id: string): CachePlugin<unknown> | undefined {
    return this.plugins.get(id);
  }

  getPlugins(): CachePlugin<unknown>[] {
    return [...this.plugins.values()];
  }
}
