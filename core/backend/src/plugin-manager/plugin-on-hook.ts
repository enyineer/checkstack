import type {
  Hook,
  HookEventMeta,
  HookSubscribeOptions,
  OutboxExecutor,
  HookUnsubscribe,
} from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import { assertHookEmittable } from "./hook-ownership";

/**
 * Builds the `onHook` a plugin receives in `afterPluginsReady`.
 *
 * The plugin API declares `onHook` as returning an unsubscribe FUNCTION, but
 * the event bus subscribes asynchronously and returns a Promise of one.
 * Handing that Promise straight to plugins made every `unsub()` in a cleanup
 * or shutdown hook throw "unsub is not a function". This adapter returns a
 * real function that waits for the subscription before removing it. A
 * subscription that fails is reported through `onSubscribeError` (it used to
 * surface only as an unhandled rejection).
 */
export function createPluginOnHook({
  eventBus,
  pluginId,
  onSubscribeError,
  track,
}: {
  eventBus: Pick<HostEventBus, "subscribe">;
  pluginId: string;
  onSubscribeError: (error: unknown) => void;
  /**
   * Receives the unsubscribe of every subscription made, so the platform can
   * remove them when the plugin is uninstalled at runtime.
   */
  track?: (unsubscribe: HookUnsubscribe) => void;
}) {
  return <T>({
    hook,
    listener,
    options,
  }: {
    hook: Hook<T>;
    listener: (payload: T, meta?: HookEventMeta) => Promise<void>;
    options?: HookSubscribeOptions;
  }): HookUnsubscribe => {
    const pending = eventBus.subscribe({ pluginId, hook, listener, options });
    pending.catch(onSubscribeError);
    const unsubscribeWhenReady: HookUnsubscribe = async () => {
      let unsubscribe: HookUnsubscribe;
      try {
        unsubscribe = await pending;
      } catch {
        return; // never subscribed, nothing to remove
      }
      await unsubscribe();
    };
    track?.(unsubscribeWhenReady);
    return unsubscribeWhenReady;
  };
}

/**
 * The context a plugin's `afterPluginsReady` receives, on top of its resolved
 * init deps: `onHook` (tracked, so uninstall removes the subscriptions),
 * `emitHook` and the value `init` returned. Shared by the boot loader and the
 * runtime loader so a plugin installed at runtime gets exactly what it gets at
 * boot.
 */
export function buildAfterPluginsReadyContext({
  resolvedDeps,
  initResult,
  eventBus,
  plugin,
  track,
  onSubscribeError,
}: {
  resolvedDeps: Record<string, unknown>;
  initResult: unknown;
  eventBus: Pick<HostEventBus, "subscribe" | "emit">;
  plugin: Pick<PluginMetadata, "pluginId" | "firstParty">;
  track?: (unsubscribe: HookUnsubscribe) => void;
  onSubscribeError: (error: unknown) => void;
}): Record<string, unknown> {
  return {
    ...resolvedDeps,
    initResult,
    onHook: createPluginOnHook({
      eventBus,
      pluginId: plugin.pluginId,
      track,
      onSubscribeError,
    }),
    emitHook: async <T>({
      hook,
      payload,
      tx,
    }: {
      hook: Hook<T>;
      payload: T;
      tx?: OutboxExecutor;
    }) => {
      assertHookEmittable({ plugin, hookId: hook.id });
      await eventBus.emit({ hook, payload, ...(tx ? { tx } : {}) });
    },
  };
}
