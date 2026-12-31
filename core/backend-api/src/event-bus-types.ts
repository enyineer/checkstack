import type { Hook } from "@checkstack/common";
import type { HookEventMeta, HookSubscribeOptions, HookUnsubscribe } from "./hooks";
import type { WorkOutcome } from "./staleness";

/**
 * What a hook emission can write through: a drizzle database or, better, the
 * `tx` of the transaction doing the write. An outbox hook (`Hook.outbox`)
 * records its event through it, so the event commits or rolls back WITH the
 * write.
 */
export interface OutboxExecutor {
  execute(query: import("drizzle-orm").SQL): PromiseLike<unknown>;
}

/** A hook listener: the typed payload plus the event-envelope metadata. */
export type HookListener<T> = (
  payload: T,
  meta?: HookEventMeta,
) => Promise<WorkOutcome>;

/**
 * The event bus a plugin receives as `coreServices.eventBus`: bound to the
 * plugin that asked for it, so a plugin can neither subscribe nor be recorded
 * under another plugin's id.
 *
 * Every subscription made through it is tracked by the platform and removed
 * again when the plugin is uninstalled, exactly like `onHook`; the returned
 * {@link HookUnsubscribe} removes one subscription earlier.
 */
export interface EventBus {
  /**
   * Subscribe to a hook. Resolves once the subscription is active.
   *
   * @example
   * ```ts
   * const unsubscribe = await eventBus.subscribe({
   *   hook: incidentHooks.created,
   *   listener: async (payload) => logger.info(`Incident ${payload.incidentId}`),
   *   options: { mode: "work-queue", workerGroup: "my-handler", staleAfterSeconds: "never" },
   * });
   * ```
   */
  subscribe<T>(args: {
    hook: Hook<T>;
    listener: HookListener<T>;
    options: HookSubscribeOptions;
  }): Promise<HookUnsubscribe>;

  /**
   * Emit a hook through the distributed queue system.
   * All instances receive broadcast hooks; one instance handles work-queue hooks.
   *
   * `meta` carries event-envelope metadata (the acting `actor`). When omitted,
   * the bus defaults to the system actor, so every emitted hook carries an
   * actor even when emitted from a background/unauthenticated context.
   */
  emit<T>(args: {
    hook: Hook<T>;
    payload: T;
    meta?: HookEventMeta;
    /**
     * When it happened, if that was not just now (the emitter found out late).
     * Listeners that act on fresh events only skip it by this time.
     */
    occurredAt?: Date;
    /**
     * For an outbox hook (`Hook.outbox`): record the event through this
     * transaction so it commits or rolls back with the write. Without it the
     * event is recorded right after, in its own statement.
     */
    tx?: OutboxExecutor;
  }): Promise<void>;

  /**
   * Emit a hook locally only (not distributed).
   * Use for instance-local hooks that should only run on THIS instance.
   * Uses Promise.allSettled to ensure one listener error doesn't block others.
   */
  emitLocal<T>(args: {
    hook: Hook<T>;
    payload: T;
    meta?: HookEventMeta;
  }): Promise<void>;
}

/**
 * The host's event bus (`hostServices.eventBus` from
 * `@checkstack/backend-api/host`): the unbound bus behind every plugin's
 * {@link EventBus}. It subscribes ON BEHALF of a plugin, so `subscribe` names
 * the owning `pluginId`; only the host composition root holds it.
 */
export interface HostEventBus {
  subscribe<T>(args: {
    /** The plugin the subscription (and its worker group) belongs to. */
    pluginId: string;
    hook: Hook<T>;
    listener: HookListener<T>;
    options: HookSubscribeOptions;
  }): Promise<HookUnsubscribe>;
  emit: EventBus["emit"];
  emitLocal: EventBus["emitLocal"];
  /**
   * Start relaying the transactional outbox (`Hook.outbox` hooks). The host
   * calls it once every plugin's listeners exist.
   */
  startOutboxRelay?(): void;
  shutdown(): Promise<void>;
}
