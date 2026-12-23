import type {
  Hook,
  HookEventMeta,
  HookSubscribeOptions,
  OutboxExecutor,
  HookUnsubscribe,
} from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";
import type { PluginMetadata } from "@checkstack/common";
import { assertHookEmittable } from "@checkstack/backend-api/host";

/**
 * Builds the `onHook` a plugin receives in `afterPluginsReady`.
 *
 * The plugin API declares `onHook` as returning an unsubscribe FUNCTION, but
 * the event bus subscribes asynchronously and returns a Promise of one.
 * Handing that Promise straight to plugins made every `unsub()` in a cleanup
 * or shutdown hook throw "unsub is not a function". This adapter returns a
 * real function that waits for the subscription before removing it. A
 * subscription that fails is reported through `onSubscribeError` (it used to
 * surface only as an unhandled rejection), and `pending` lets the loader wait
 * for the ones made while the plugin starts and refuse a plugin whose
 * subscription failed: a cleanup that silently never runs is worse than a boot
 * error.
 */
export function createPluginOnHook({
  eventBus,
  pluginId,
  onSubscribeError,
  track,
  pending: collected,
}: {
  eventBus: Pick<HostEventBus, "subscribe">;
  pluginId: string;
  onSubscribeError: (error: unknown) => void;
  /** Receives the outcome of every subscription, see {@link settleSubscriptions}. */
  pending?: Promise<unknown>[];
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
    options: HookSubscribeOptions;
  }): HookUnsubscribe => {
    const pending = eventBus.subscribe({ pluginId, hook, listener, options });
    pending.catch(onSubscribeError);
    collected?.push(pending);
    const unsubscribeWhenReady: HookUnsubscribe = async (args) => {
      let unsubscribe: HookUnsubscribe;
      try {
        unsubscribe = await pending;
      } catch {
        return; // never subscribed, nothing to remove
      }
      await unsubscribe(args);
    };
    track?.(unsubscribeWhenReady);
    return unsubscribeWhenReady;
  };
}

/**
 * Wait for the subscriptions collected in `pending` and throw the first failure
 * (a duplicate `workerGroup`, say). Empties the list.
 */
export async function settleSubscriptions({
  pending,
}: {
  pending: Promise<unknown>[];
}): Promise<void> {
  await Promise.all(pending.splice(0));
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
  pending,
}: {
  resolvedDeps: Record<string, unknown>;
  initResult: unknown;
  eventBus: Pick<HostEventBus, "subscribe" | "emit">;
  plugin: Pick<PluginMetadata, "pluginId" | "firstParty">;
  track?: (unsubscribe: HookUnsubscribe) => void;
  onSubscribeError: (error: unknown) => void;
  pending?: Promise<unknown>[];
}): Record<string, unknown> {
  return {
    ...resolvedDeps,
    initResult,
    onHook: createPluginOnHook({
      eventBus,
      pluginId: plugin.pluginId,
      track,
      onSubscribeError,
      pending,
    }),
    emitHook: async <T>({
      hook,
      payload,
      tx,
      occurredAt,
    }: {
      hook: Hook<T>;
      payload: T;
      tx?: OutboxExecutor;
      occurredAt?: Date;
    }) => {
      assertHookEmittable({ plugin, hookId: hook.id });
      await eventBus.emit({ hook, payload, ...(tx ? { tx } : {}), occurredAt });
    },
  };
}
