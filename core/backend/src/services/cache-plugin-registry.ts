import { enforceConfigBounds } from "@checkstack/backend-api";
import type {
  CachePlugin,
  CachePluginRegistry,
} from "@checkstack/cache-api";

export class CachePluginRegistryImpl implements CachePluginRegistry {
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
