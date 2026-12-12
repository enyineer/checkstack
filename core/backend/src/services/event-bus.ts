import {
  UnrecoverableJobError,
  type Queue,
  type QueueManager,
} from "@checkstack/queue-api";
import type {
  Hook,
  HookEventMeta,
  HookSubscribeOptions,
  HookUnsubscribe,
  Logger,
} from "@checkstack/backend-api";
import type { EventBus as IEventBus } from "@checkstack/backend-api";
import { SYSTEM_ACTOR, countLabel, extractErrorMessage } from "@checkstack/common";

export type HookListener<T> = (
  payload: T,
  meta?: HookEventMeta,
) => Promise<void>;

/**
 * Internal queue envelope. Hooks are enqueued wrapped so event metadata (the
 * acting `actor`) rides alongside the typed payload through the distributed
 * queue. `invokeListener` unwraps it before calling listeners, so subscribers
 * still receive the payload as their first argument (plus optional `meta`).
 */
const HOOK_ENVELOPE_MARKER = "__checkstackHookEnvelope" as const;

interface HookEnvelope<T> {
  [HOOK_ENVELOPE_MARKER]: 1;
  payload: T;
  meta: HookEventMeta;
}

function isHookEnvelope(data: unknown): data is HookEnvelope<unknown> {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as Record<string, unknown>)[HOOK_ENVELOPE_MARKER] === 1
  );
}

/**
 * Unwrap queued hook data into `{ payload, meta }`. Data emitted before the
 * envelope existed (or enqueued by other producers) is treated as a raw
 * payload with the system actor, so delivery stays backward compatible.
 */
function unwrapHookData(data: unknown): {
  payload: unknown;
  meta: HookEventMeta;
} {
  if (isHookEnvelope(data)) {
    return { payload: data.payload, meta: data.meta };
  }
  return { payload: data, meta: { actor: SYSTEM_ACTOR } };
}

/**
 * A listener with its payload type erased for the per-hook registry. `deliver`
 * closes over the typed hook and listener: it parses the delivered data with
 * the hook's `payload` schema and only then calls the listener, so erasing `T`
 * here loses no check.
 */
type DeliverHook = (data: unknown, meta: HookEventMeta) => Promise<void>;

/** Thrown by {@link bindHookListener} when a payload does not match its hook. */
class HookPayloadMismatchError extends UnrecoverableJobError {}

/**
 * Bind a typed listener to its hook: the ONE place a hook listener's `T` is
 * erased. A payload the hook's schema rejects (a queued event from an older
 * release whose shape no longer parses, a producer that bypassed the types) is
 * reported as a {@link HookPayloadMismatchError}, which the queue backends move
 * to `failed` without retrying.
 */
export function bindHookListener<T>({
  hook,
  listener,
}: {
  hook: Hook<T>;
  listener: HookListener<T>;
}): DeliverHook {
  return async (data, meta) => {
    const parsed = hook.payload.safeParse(data);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map(
          (issue) =>
            `${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`,
        )
        .join("; ");
      throw new HookPayloadMismatchError(
        `Hook '${hook.id}' delivered a payload that does not match its schema; dropped without retry. Issues: ${issues}`,
        { cause: parsed.error },
      );
    }
    await listener(parsed.data, meta);
  };
}

interface ListenerRegistration {
  id: string;
  pluginId: string;
  hookId: string;
  consumerGroup: string;
  deliver: DeliverHook;
  mode: "broadcast" | "work-queue";
}

interface LocalListenerRegistration {
  id: string;
  pluginId: string;
  hookId: string;
  deliver: DeliverHook;
}

/**
 * EventBus service for distributed event/hook system
 *
 * Leverages the Queue system to provide pub/sub patterns that work
 * across multiple backend instances.
 */
export class EventBus implements IEventBus {
  private queueChannels = new Map<string, Queue<unknown>>();
  private listeners = new Map<string, ListenerRegistration[]>();
  private localListeners = new Map<string, LocalListenerRegistration[]>();
  private workerGroups = new Map<string, Set<string>>(); // pluginId -> Set<workerGroup>
  private instanceId = crypto.randomUUID();

  constructor(private queueManager: QueueManager, private logger: Logger) {}

  /**
   * Subscribe to a hook
   */
  async subscribe<T>(
    pluginId: string,
    hook: Hook<T>,
    listener: HookListener<T>,
    options: HookSubscribeOptions = {}
  ): Promise<HookUnsubscribe> {
    // Type narrowing for discriminated union
    const mode = options.mode ?? "broadcast";
    const workerGroup =
      "workerGroup" in options ? options.workerGroup : undefined;
    const maxRetries = "maxRetries" in options ? options.maxRetries ?? 3 : 3;

    // Handle instance-local mode separately (no queue involvement)
    if (mode === "instance-local") {
      return this.subscribeLocal(pluginId, hook, listener);
    }

    // Validation: workerGroup required for work-queue mode
    if (mode === "work-queue" && !workerGroup) {
      throw new Error(
        `workerGroup is required when mode is 'work-queue' for hook ${hook.id} in plugin ${pluginId}`
      );
    }

    // Duplicate detection
    if (mode === "work-queue" && workerGroup) {
      const pluginWorkerGroups = this.workerGroups.get(pluginId) || new Set();

      if (pluginWorkerGroups.has(workerGroup)) {
        throw new Error(
          `Duplicate workerGroup '${workerGroup}' detected in plugin ${pluginId} for hook ${hook.id}. ` +
            `Each workerGroup must be unique within a plugin.`
        );
      }

      pluginWorkerGroups.add(workerGroup);
      this.workerGroups.set(pluginId, pluginWorkerGroups);
    }

    // Determine consumer group with plugin namespacing
    const consumerGroup =
      mode === "broadcast"
        ? `${pluginId}.${hook.id}.broadcast.${this.instanceId}` // Unique per instance
        : `${pluginId}.${workerGroup}`; // Shared across instances (namespaced)

    const listenerId = crypto.randomUUID();

    const registration: ListenerRegistration = {
      id: listenerId,
      pluginId,
      hookId: hook.id,
      consumerGroup,
      deliver: bindHookListener({ hook, listener }),
      mode,
    };

    const listeners = this.listeners.get(hook.id) || [];
    listeners.push(registration);
    this.listeners.set(hook.id, listeners);

    // Create queue channel if needed
    if (!this.queueChannels.has(hook.id)) {
      const channel = this.queueManager.getQueue<T>(hook.id);
      this.queueChannels.set(hook.id, channel);

      this.logger.debug(`Created event channel for hook: ${hook.id}`);
    }

    const channel = this.queueChannels.get(hook.id)!;

    // Register consumer with appropriate group
    await channel.consume(
      async (job) => {
        // Find listener by ID and invoke
        const currentListeners = this.listeners.get(hook.id) || [];
        const targetListener = currentListeners.find(
          (l) => l.id === listenerId
        );

        if (targetListener) {
          await this.invokeListener(targetListener, job.data);
        }
      },
      {
        consumerGroup,
        maxRetries: mode === "work-queue" ? maxRetries : 0,
      }
    );

    this.logger.debug(
      `Subscribed to hook ${hook.id} (plugin: ${pluginId}, mode: ${mode}, group: ${consumerGroup})`
    );

    // Return unsubscribe function
    return async () => {
      await this.unsubscribe(pluginId, hook.id, listenerId, workerGroup);
    };
  }

  /**
   * Unsubscribe from a hook
   */
  private async unsubscribe(
    pluginId: string,
    hookId: string,
    listenerId: string,
    workerGroup?: string
  ): Promise<void> {
    // Remove listener registration
    const listeners = this.listeners.get(hookId) || [];
    const updatedListeners = listeners.filter((l) => l.id !== listenerId);

    if (updatedListeners.length === 0) {
      this.listeners.delete(hookId);

      // Stop queue if no more listeners
      const channel = this.queueChannels.get(hookId);
      if (channel) {
        await channel.stop();
        this.queueChannels.delete(hookId);
      }
    } else {
      this.listeners.set(hookId, updatedListeners);
    }

    // Remove from workerGroup tracking
    if (workerGroup) {
      const pluginWorkerGroups = this.workerGroups.get(pluginId);
      if (pluginWorkerGroups) {
        pluginWorkerGroups.delete(workerGroup);
        if (pluginWorkerGroups.size === 0) {
          this.workerGroups.delete(pluginId);
        }
      }
    }

    this.logger.debug(
      `Unsubscribed listener ${listenerId} from hook ${hookId}`
    );
  }

  /**
   * Emit a hook.
   *
   * Skips the underlying queue enqueue when no listener has been
   * registered for the hook in this process. Without this guard, hooks
   * with no subscribers (e.g. `core.plugin.initialized` when no plugin
   * has registered a listener) would accumulate jobs in the in-memory
   * queue forever — they'd be enqueued, no consumer group exists to
   * process them, and `processNext` short-circuits before its cleanup
   * pass when `consumerGroups.size === 0`.
   *
   * Note: this checks listeners in the *local process*. In distributed
   * deployments with a Redis-backed queue, a subscriber on another
   * replica would never see the event under this rule. Callers that
   * need cross-process delivery must therefore ensure at least one
   * listener registers on every replica that should receive the hook.
   */
  async emit<T>(
    hook: Hook<T>,
    payload: T,
    meta?: HookEventMeta,
  ): Promise<void> {
    const hasDistributedListeners =
      (this.listeners.get(hook.id)?.length ?? 0) > 0;
    const hasLocalListeners =
      (this.localListeners.get(hook.id)?.length ?? 0) > 0;

    if (!hasDistributedListeners && !hasLocalListeners) {
      this.logger.debug(
        `Dropped hook ${hook.id}: no listeners registered`,
      );
      return;
    }

    try {
      let channel = this.queueChannels.get(hook.id);

      // Create channel lazily if not exists
      if (!channel) {
        channel = this.queueManager.getQueue<unknown>(hook.id);
        this.queueChannels.set(hook.id, channel);
      }

      // Enqueue the payload wrapped in an envelope so the acting actor
      // (defaulting to the system actor for background/unauthenticated emits)
      // travels with it.
      const envelope: HookEnvelope<T> = {
        [HOOK_ENVELOPE_MARKER]: 1,
        payload,
        meta: meta ?? { actor: SYSTEM_ACTOR },
      };
      await channel.enqueue(envelope);
    } catch (error) {
      // A best-effort hook (`defineHook({ bestEffort: true })`) is a liveness
      // signal: its emitter already committed its own work and consumers
      // reconcile on the next event, so a delivery failure is logged, never
      // thrown at the emitter. Every other hook surfaces the failure.
      if (!hook.bestEffort) throw error;
      this.logger.warn(
        `Best-effort hook ${hook.id} could not be delivered: ${extractErrorMessage(error)}`,
      );
      return;
    }
    this.logger.debug(`Emitted hook: ${hook.id}`);
  }

  /**
   * Emit a hook locally only (not distributed).
   * Use this for instance-local hooks like pluginDeregistering.
   * Uses Promise.allSettled to ensure one listener error doesn't block others.
   */
  async emitLocal<T>(
    hook: Hook<T>,
    payload: T,
    meta?: HookEventMeta,
  ): Promise<void> {
    const registrations = this.localListeners.get(hook.id) || [];

    if (registrations.length === 0) {
      this.logger.debug(`No local listeners for hook: ${hook.id}`);
      return;
    }

    // Local hooks bypass the queue, so deliver `meta` straight to listeners
    // (defaulting to the system actor when none was provided).
    const resolvedMeta: HookEventMeta = meta ?? { actor: SYSTEM_ACTOR };
    const results = await Promise.allSettled(
      registrations.map(async (reg) => {
        try {
          await reg.deliver(payload, resolvedMeta);
          this.logger.debug(
            `Local listener ${reg.id} (${reg.pluginId}) processed successfully`
          );
        } catch (error) {
          this.logger.error(
            `Local listener ${reg.id} (${reg.pluginId}) failed:`,
            error
          );
          throw error;
        }
      })
    );

    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length > 0) {
      this.logger.warn(
        `${failures.length}/${registrations.length} local listeners failed for hook: ${hook.id}`
      );
    }

    this.logger.debug(
      `Emitted local hook: ${hook.id} (${countLabel({ count: registrations.length, singular: "listener" })})`
    );
  }

  /**
   * Subscribe to a hook in instance-local mode (not distributed)
   */
  private async subscribeLocal<T>(
    pluginId: string,
    hook: Hook<T>,
    listener: HookListener<T>
  ): Promise<HookUnsubscribe> {
    const listenerId = crypto.randomUUID();

    const registration: LocalListenerRegistration = {
      id: listenerId,
      pluginId,
      hookId: hook.id,
      deliver: bindHookListener({ hook, listener }),
    };

    const registrations = this.localListeners.get(hook.id) || [];
    registrations.push(registration);
    this.localListeners.set(hook.id, registrations);

    this.logger.debug(
      `Subscribed to local hook ${hook.id} (plugin: ${pluginId})`
    );

    // Return unsubscribe function
    return async () => {
      const current = this.localListeners.get(hook.id) || [];
      const updated = current.filter((l) => l.id !== listenerId);

      if (updated.length === 0) {
        this.localListeners.delete(hook.id);
      } else {
        this.localListeners.set(hook.id, updated);
      }

      this.logger.debug(
        `Unsubscribed local listener ${listenerId} from hook ${hook.id}`
      );
    };
  }

  /**
   * Invoke a listener with error handling
   */
  private async invokeListener(
    registration: ListenerRegistration,
    data: unknown
  ): Promise<void> {
    const { payload, meta } = unwrapHookData(data);
    try {
      await registration.deliver(payload, meta);
      this.logger.debug(
        `Listener ${registration.id} (${registration.consumerGroup}) processed successfully`
      );
    } catch (error) {
      this.logger.error(
        `Listener ${registration.id} (${registration.consumerGroup}) failed:`,
        error
      );
      throw error; // Let queue handle retry
    }
  }

  /**
   * Shutdown the event bus
   */
  async shutdown(): Promise<void> {
    await Promise.all(
      [...this.queueChannels.values()].map((channel) => channel.stop())
    );
    this.logger.info("EventBus shut down");
  }
}
