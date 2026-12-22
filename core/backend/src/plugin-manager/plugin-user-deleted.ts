import {
  coreHooks,
  type EventBus,
  type HookUnsubscribe,
  type SafeDatabase,
  type UserDeletedContext,
} from "@checkstack/backend-api";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { createScopedDb } from "../utils/scoped-db";
import { rootLogger } from "../logger";
import { createPluginOnHook } from "./plugin-on-hook";

/** One `env.onUserDeleted(handler, { workerGroup })` registration. */
export interface UserDeletedHandler {
  handler: (context: UserDeletedContext) => Promise<void>;
  workerGroup: string;
}

/**
 * Subscribe a plugin's `env.onUserDeleted` handlers to the user-deleted hook.
 *
 * One work-queue subscription per handler, in the consumer group
 * `<pluginId>.<workerGroup>`, so a deletion is cleaned up ONCE per cluster and
 * a failing cleanup is retried by the queue. Each run is a transaction on the
 * plugin's own schema: the cleanup commits or rolls back as one.
 */
export function createUserDeletedSubscriber({
  pluginId,
  handlers,
  eventBus,
  db,
  track,
  pending,
}: {
  pluginId: string;
  /** Receives the outcome of every subscription, for the loader to await. */
  pending?: Promise<unknown>[];
  /** Receives each subscription's unsubscribe (removed on uninstall). */
  track?: (unsubscribe: HookUnsubscribe) => void;
  handlers: readonly UserDeletedHandler[];
  eventBus: Pick<EventBus, "subscribe">;
  db: SafeDatabase<Record<string, unknown>>;
}): () => void {
  // Handlers may be registered up to the end of `afterPluginsReady`; each call
  // subscribes the ones added since the previous call, never one twice.
  let subscribed = 0;
  return () => {
    if (subscribed >= handlers.length) return;
    subscribeFrom({ from: subscribed });
    subscribed = handlers.length;
  };

  function subscribeFrom({ from }: { from: number }): void {
  const onHook = createPluginOnHook({
    eventBus,
    pluginId,
    track,
    pending,
    onSubscribeError: (error) =>
      rootLogger.error(`Hook subscription failed for ${pluginId}:`, error),
  });
  const scopedDb = createScopedDb(db, getPluginSchemaName(pluginId));
  for (const { handler, workerGroup } of handlers.slice(from)) {
    onHook({
      hook: coreHooks.userDeleted,
      listener: async ({ userId }) => {
        await scopedDb.transaction(async (tx) => {
          await handler({ userId, tx });
        });
      },
      // Personal data goes, however late the event arrives.
      options: { mode: "work-queue", workerGroup, staleAfterSeconds: "never" },
    });
  }
  }
}
