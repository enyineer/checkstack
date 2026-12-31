import type { EventBus, HookUnsubscribe } from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import { assertHookEmittable } from "@checkstack/backend-api/host";

/**
 * The `coreServices.eventBus` a plugin receives: the host's bus bound to the
 * plugin's own id. A plugin cannot subscribe under another plugin's name, and
 * every subscription it makes is handed to `track`, so the platform removes it
 * when the plugin is uninstalled (the same guarantee `onHook` gives).
 */
export function createPluginEventBus({
  bus,
  plugin,
  track,
}: {
  bus: Pick<HostEventBus, "subscribe" | "emit" | "emitLocal">;
  plugin: Pick<PluginMetadata, "pluginId" | "firstParty">;
  track?: (unsubscribe: HookUnsubscribe) => void;
}): EventBus {
  const { pluginId } = plugin;
  return {
    emit: async (args) => {
      assertHookEmittable({ plugin, hookId: args.hook.id });
      await bus.emit(args);
    },
    emitLocal: async (args) => {
      assertHookEmittable({ plugin, hookId: args.hook.id });
      await bus.emitLocal(args);
    },
    subscribe: async ({ hook, listener, options }) => {
      const unsubscribe = await bus.subscribe({
        pluginId,
        hook,
        listener,
        options,
      });
      track?.(unsubscribe);
      return unsubscribe;
    },
  };
}
