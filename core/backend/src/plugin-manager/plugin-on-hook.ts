import type {
  EventBus,
  Hook,
  HookEventMeta,
  HookSubscribeOptions,
  HookUnsubscribe,
} from "@checkstack/backend-api";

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
  eventBus: Pick<EventBus, "subscribe">;
  pluginId: string;
  onSubscribeError: (error: unknown) => void;
  /**
   * Receives the unsubscribe of every subscription made, so the platform can
   * remove them when the plugin is uninstalled at runtime.
   */
  track?: (unsubscribe: HookUnsubscribe) => void;
}) {
  return <T>(
    hook: Hook<T>,
    listener: (payload: T, meta?: HookEventMeta) => Promise<void>,
    options?: HookSubscribeOptions,
  ): HookUnsubscribe => {
    const pending = eventBus.subscribe(pluginId, hook, listener, options);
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
