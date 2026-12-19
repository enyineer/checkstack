import type { EventBus, HookUnsubscribe } from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";

/**
 * The `coreServices.eventBus` a plugin receives: the host's bus bound to the
 * plugin's own id. A plugin cannot subscribe under another plugin's name, and
 * every subscription it makes is handed to `track`, so the platform removes it
 * when the plugin is uninstalled (the same guarantee `onHook` gives).
 */
export function createPluginEventBus({
  bus,
  pluginId,
  track,
}: {
  bus: Pick<HostEventBus, "subscribe" | "emit" | "emitLocal">;
  pluginId: string;
  track?: (unsubscribe: HookUnsubscribe) => void;
}): EventBus {
  return {
    emit: (args) => bus.emit(args),
    emitLocal: (args) => bus.emitLocal(args),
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
