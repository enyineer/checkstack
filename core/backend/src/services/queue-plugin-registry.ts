import { enforceConfigBounds } from "@checkstack/backend-api";
import type { QueuePlugin } from "@checkstack/queue-api";

/**
 * The queue backends registered on this instance. Plugins contribute through
 * `queueBackendExtensionPoint`; readers go through `QueueManager`.
 */
export class QueuePluginRegistryImpl {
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
