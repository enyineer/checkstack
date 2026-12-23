import {
  UnrecoverableJobError,
  type ConsumeOptions,
  type Queue,
  type QueueJob,
  type QueueManager,
  type QueueSubscription,
} from "@checkstack/queue-api";
import type {
  HookEventMeta,
  HookListener,
  HookSubscribeOptions,
  HookUnsubscribe,
  OutboxExecutor,
} from "@checkstack/backend-api";
import type { Hook, Logger } from "@checkstack/common";
import { isStale, type StaleAfter, type WorkOutcome } from "@checkstack/backend-api";
import type { HostEventBus } from "@checkstack/backend-api/host";
import {
  createHookOutboxRelay,
  type HookOutboxRelay,
  type HookOutboxRow,
  type HookOutboxStore,
} from "./hook-outbox";
import { SYSTEM_ACTOR, countLabel, extractErrorMessage } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";

/**
 * How the delivery of an event reads in the list of jobs. The first part of a
 * hook id is the plugin: "incident.incident.created" is "incident created".
 */
function eventJobLabel({ hookId }: { hookId: string }): string {
  const [, ...event] = hookId.split(".");
  return `Pass on an event: ${event.join(" ").replaceAll("-", " ") || hookId}`;
}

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
type DeliverHook = (data: unknown, meta: HookEventMeta) => Promise<WorkOutcome>;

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
      throw new HookPayloadMismatchError({
        message: `Hook '${hook.id}' delivered a payload that does not match its schema; dropped without retry. Issues: ${issues}`,
        cause: parsed.error,
      });
    }
    return await listener(parsed.data, meta);
  };
}

interface ListenerRegistration {
  id: string;
  pluginId: string;
  hookId: string;
  consumerGroup: string;
  /** The queue skipped events are counted under. */
  queueId: string;
  staleAfterSeconds: StaleAfter;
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
export class EventBus implements HostEventBus {
  private queueChannels = new Map<string, Queue<unknown>>();
  private listeners = new Map<string, ListenerRegistration[]>();
  private localListeners = new Map<string, LocalListenerRegistration[]>();
  private workerGroups = new Map<string, Set<string>>(); // pluginId -> Set<workerGroup>
  /**
   * Worker groups this process stopped consuming without giving them up, per
   * hook: their plugin is being upgraded, or runs on other instances only.
   */
  private keptGroups = new Map<string, Set<string>>();
  private instanceId = crypto.randomUUID();

  private outbox:
    | { store: HookOutboxStore; executor: OutboxExecutor; relay: HookOutboxRelay }
    | undefined;

  constructor(private queueManager: QueueManager, private logger: Logger) {}

  /**
   * Turn on the transactional outbox for `Hook.outbox` hooks: `emit` records
   * them through `store` and a relay (started with {@link startOutboxRelay})
   * hands them to the queue. Without it such a hook is enqueued directly.
   * `executor` is the platform database a non-transactional emit writes through.
   */
  configureOutbox({
    store,
    executor,
    relayOptions,
  }: {
    store: HookOutboxStore;
    executor: OutboxExecutor;
    relayOptions?: Partial<Parameters<typeof createHookOutboxRelay>[0]>;
  }): HookOutboxRelay {
    const relay = createHookOutboxRelay({
      store,
      logger: this.logger,
      deliver: (row) => this.deliverOutboxRow({ row }),
      ...relayOptions,
    });
    this.outbox = { store, executor, relay };
    return relay;
  }

  /** Start draining the outbox. Call once every plugin's listeners exist. */
  startOutboxRelay(): void {
    this.outbox?.relay.start();
  }

  /** Hand one outbox row to the queue (the relay's `deliver`). */
  private async deliverOutboxRow({ row }: { row: HookOutboxRow }): Promise<void> {
    // Same rule as a direct emit: nothing listens in this process, nothing to queue.
    if (!this.isAwaited({ hookId: row.hookId })) {
      this.logger.debug(`Dropped outbox hook ${row.hookId}: no listeners registered`);
      return;
    }
    let channel = this.queueChannels.get(row.hookId);
    if (!channel) {
      channel = this.queueManager.getQueue<unknown>(row.queueId);
      this.queueChannels.set(row.hookId, channel);
    }
    const envelope: HookEnvelope<unknown> = {
      [HOOK_ENVELOPE_MARKER]: 1,
      payload: row.payload,
      // With its `occurredAt`: a row that waited here while no pod ran does not
      // get younger by that.
      meta: row.meta,
    };
    // A relay that dies between this and marking the row hands it over again.
    await channel.enqueue({
      data: envelope,
      options: { jobId: `outbox:${row.id}` },
    });
  }

  /**
   * Subscribe to a hook
   */
  async subscribe<T>({
    pluginId,
    hook,
    listener,
    options,
  }: {
    pluginId: string;
    hook: Hook<T>;
    listener: HookListener<T>;
    options: HookSubscribeOptions;
  }): Promise<HookUnsubscribe> {
    // Type narrowing for discriminated union
    const { mode } = options;
    const workerGroup =
      "workerGroup" in options ? options.workerGroup : undefined;
    const maxRetries = options.maxRetries ?? 3;

    // Handle instance-local mode separately (no queue involvement)
    if (mode === "instance-local") {
      return this.subscribeLocal({ pluginId, hook, listener });
    }

    // Validation: workerGroup required for work-queue mode
    if (mode === "work-queue" && !workerGroup) {
      throw pluginError({ code: "CSP507", message: `workerGroup is required when mode is 'work-queue' for hook ${hook.id} in plugin ${pluginId}` });
    }

    // Duplicate detection
    if (mode === "work-queue" && workerGroup) {
      const pluginWorkerGroups = this.workerGroups.get(pluginId) || new Set();

      if (pluginWorkerGroups.has(workerGroup)) {
        throw pluginError({ code: "CSP507", message: `Duplicate workerGroup '${workerGroup}' detected in plugin ${pluginId} for hook ${hook.id}. ` +
            `Each workerGroup must be unique within a plugin.` });
      }

      pluginWorkerGroups.add(workerGroup);
      this.workerGroups.set(pluginId, pluginWorkerGroups);
    }

    const listenerId = crypto.randomUUID();
    // A broadcast listener is a group of its own: every listener of every
    // instance gets each event. A worker group is shared by all instances.
    const consumerGroup =
      mode === "broadcast"
        ? `${pluginId}.${hook.queueId}.broadcast.${this.instanceId}.${listenerId}`
        : `${pluginId}.${workerGroup}`;

    const registration: ListenerRegistration = {
      id: listenerId,
      pluginId,
      hookId: hook.id,
      consumerGroup,
      queueId: hook.queueId,
      staleAfterSeconds:
        options.mode === "work-queue" ? options.staleAfterSeconds : "never",
      deliver: bindHookListener({ hook, listener }),
      mode,
    };

    const listeners = this.listeners.get(hook.id) || [];
    listeners.push(registration);
    this.listeners.set(hook.id, listeners);
    this.keptGroups.get(hook.id)?.delete(consumerGroup);

    // Create queue channel if needed
    if (!this.queueChannels.has(hook.id)) {
      const channel = this.queueManager.getQueue<T>(hook.queueId);
      this.queueChannels.set(hook.id, channel);

      this.logger.debug(`Created event channel for hook: ${hook.id}`);
    }

    const channel = this.queueChannels.get(hook.id)!;
    this.queueManager.labelJobs([
      { queue: hook.queueId, consumerGroup, label: eventJobLabel({ hookId: hook.id }) },
    ]);

    // Register consumer with appropriate group
    const handleJob = async (job: QueueJob<unknown>) => {
      // Find listener by ID and invoke
      const currentListeners = this.listeners.get(hook.id) || [];
      const targetListener = currentListeners.find((l) => l.id === listenerId);

      if (targetListener) {
        await this.invokeListener({ registration: targetListener, job });
      }
    };
    const consumeOptions: ConsumeOptions = {
      consumerGroup,
      groupLifetime: mode === "work-queue" ? "shared" : "instance",
      maxRetries: mode === "work-queue" ? maxRetries : 0,
    };
    const subscriptions: QueueSubscription[] = [
      await channel.consume({ consumer: handleJob, options: consumeOptions }),
    ];

    // A renamed hook keeps draining its retired queue(s): deliveries enqueued
    // under the old id before an upgrade still reach the same consumer group.
    // The pinned queue (`queueId`) is already consumed above; drain the others.
    const legacyIds = (hook.legacyIds ?? []).filter((id) => id !== hook.queueId);
    for (const legacyId of legacyIds) {
      let legacyChannel = this.queueChannels.get(legacyId);
      if (!legacyChannel) {
        legacyChannel = this.queueManager.getQueue<T>(legacyId);
        this.queueChannels.set(legacyId, legacyChannel);
      }
      subscriptions.push(
        await legacyChannel.consume({
          consumer: handleJob,
          options: consumeOptions,
        }),
      );
    }

    this.logger.debug(
      `Subscribed to hook ${hook.id} (plugin: ${pluginId}, mode: ${mode}, group: ${consumerGroup})`
    );

    return async ({ deleteGroup = false } = {}) => {
      if (mode === "work-queue") {
        const kept = this.keptGroups.get(hook.id) ?? new Set<string>();
        if (deleteGroup) kept.delete(consumerGroup);
        else kept.add(consumerGroup);
        this.keptGroups.set(hook.id, kept);
      }
      // Before the listener goes: an event handed over in between would find
      // nobody and count as done.
      try {
        for (const subscription of subscriptions) {
          await subscription.close({ deleteGroup });
        }
      } finally {
        const remaining = (this.listeners.get(hook.id) ?? []).filter(
          (entry) => entry.id !== listenerId,
        );
        if (remaining.length > 0) this.listeners.set(hook.id, remaining);
        else this.listeners.delete(hook.id);
        if (workerGroup) this.workerGroups.get(pluginId)?.delete(workerGroup);
      }
      this.logger.debug(
        `Unsubscribed listener ${listenerId} from hook ${hook.id}`,
      );
    };
  }

  /** Somebody consumes the hook's queue: a listener here, or a kept group. */
  private isAwaited({ hookId }: { hookId: string }): boolean {
    return (
      (this.listeners.get(hookId)?.length ?? 0) > 0 ||
      (this.keptGroups.get(hookId)?.size ?? 0) > 0
    );
  }

  /**
   * Emit a hook.
   *
   * Skips the underlying queue enqueue when no listener has been
   * registered for the hook in this process. A queue holds the jobs of a
   * queue without any consumer group for the first one that registers, so
   * hooks nobody subscribes to (e.g. `core.plugin.initialized`) would
   * accumulate there forever.
   *
   * Note: this checks listeners in the *local process*. In distributed
   * deployments with a Redis-backed queue, a subscriber on another
   * replica would never see the event under this rule. Callers that
   * need cross-process delivery must therefore ensure at least one
   * listener registers on every replica that should receive the hook.
   */
  async emit<T>({
    hook,
    payload,
    meta,
    tx,
    occurredAt = new Date(),
  }: {
    hook: Hook<T>;
    payload: T;
    meta?: HookEventMeta;
    tx?: OutboxExecutor;
    occurredAt?: Date;
  }): Promise<void> {
    // Tell the EMITTER about a payload its own schema rejects. Every listener
    // would drop the event, and nobody would connect that to this call.
    const checked = hook.payload.safeParse(payload);
    if (!checked.success) {
      const problem = pluginError({
        code: "CSP316",
        message:
          `Hook '${hook.id}' was emitted with a payload its schema rejects, so no listener would receive it: ` +
          `${checked.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("; ")}. ` +
          `Emit what the schema accepts. A schema with a .transform() to another type cannot be used for a hook.`,
      });
      // The emitter's own write is done: in production the lost event is logged
      // instead of turned into a failed request.
      if (process.env.NODE_ENV !== "production") throw problem;
      this.logger.error(problem.message);
      return;
    }

    const eventMeta: HookEventMeta = {
      ...(meta ?? { actor: SYSTEM_ACTOR }),
      eventId: crypto.randomUUID(),
      occurredAt: occurredAt.toISOString(),
    };

    // Instance-local listeners only hear `emitLocal`.
    if (!this.isAwaited({ hookId: hook.id })) {
      this.logger.debug(
        `Dropped hook ${hook.id}: no listeners registered`,
      );
      return;
    }

    // An outbox hook is RECORDED (in the caller's transaction when given), not
    // enqueued: the relay hands it to the queue with at-least-once retry, so a
    // bus outage neither fails the emitter nor loses the event.
    if (hook.outbox && this.outbox) {
      await this.outbox.store.insert({
        executor: tx ?? this.outbox.executor,
        hookId: hook.id,
        queueId: hook.queueId,
        payload,
        meta: eventMeta,
      });
      this.outbox.relay.kick();
      this.logger.debug(`Recorded outbox hook: ${hook.id}`);
      return;
    }

    try {
      let channel = this.queueChannels.get(hook.id);

      // Create channel lazily if not exists
      if (!channel) {
        channel = this.queueManager.getQueue<unknown>(hook.queueId);
        this.queueChannels.set(hook.id, channel);
      }

      // Enqueue the payload wrapped in an envelope so the acting actor
      // (defaulting to the system actor for background/unauthenticated emits)
      // travels with it.
      const envelope: HookEnvelope<T> = {
        [HOOK_ENVELOPE_MARKER]: 1,
        payload,
        meta: eventMeta,
      };
      await channel.enqueue({ data: envelope });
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
  async emitLocal<T>({
    hook,
    payload,
    meta,
  }: {
    hook: Hook<T>;
    payload: T;
    meta?: HookEventMeta;
  }): Promise<void> {
    const registrations = this.localListeners.get(hook.id) || [];

    if (registrations.length === 0) {
      this.logger.debug(`No local listeners for hook: ${hook.id}`);
      return;
    }

    // Local hooks bypass the queue, so deliver `meta` straight to listeners
    // (defaulting to the system actor when none was provided).
    const resolvedMeta: HookEventMeta = {
      ...(meta ?? { actor: SYSTEM_ACTOR }),
      eventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
    };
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
  private async subscribeLocal<T>({
    pluginId,
    hook,
    listener,
  }: {
    pluginId: string;
    hook: Hook<T>;
    listener: HookListener<T>;
  }): Promise<HookUnsubscribe> {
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
  private async invokeListener({
    registration,
    job,
  }: {
    registration: ListenerRegistration;
    job: QueueJob<unknown>;
  }): Promise<void> {
    const { payload, meta } = unwrapHookData(job.data);
    try {
      // An event an older release queued has no id and time of its own: the
      // job's are just as stable across retries.
      const known = {
        eventId: job.id,
        occurredAt: job.dueAt.toISOString(),
        ...meta,
      };
      const stale =
        isStale({
          since: new Date(known.occurredAt),
          staleAfterSeconds: registration.staleAfterSeconds,
        }) || (await registration.deliver(payload, known)) === "stale";
      if (stale) {
        this.queueManager.recordSkippedJob({
          queue: registration.queueId,
          consumerGroup: registration.consumerGroup,
          dueAt: new Date(known.occurredAt),
        });
        return;
      }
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
    await this.outbox?.relay.stop();
    await Promise.all(
      [...this.queueChannels.values()].map((channel) => channel.stop())
    );
    this.logger.info("EventBus shut down");
  }
}
