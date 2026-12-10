import { enforceConfigBounds } from "@checkstack/backend-api";
import { QueuePlugin, QueuePluginRegistry } from "@checkstack/queue-api";

export class QueuePluginRegistryImpl implements QueuePluginRegistry {
  private plugins = new Map<string, QueuePlugin<unknown>>();

  register(plugin: QueuePlugin<unknown>): void {
    enforceConfigBounds({
      label: `queue plugin:${plugin.id}`,
      schema: plugin.config.schema,
    });
    this.plugins.set(plugin.id, plugin);
  }

  getPlugin(id: string): QueuePlugin<unknown> | undefined {
    return this.plugins.get(id);
  }

  getPlugins(): QueuePlugin<unknown>[] {
    return [...this.plugins.values()];
  }
}
