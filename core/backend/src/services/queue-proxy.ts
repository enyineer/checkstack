import {
  assertConsumeOptions,
  assertEnqueueOptions,
  assertRecurringOptions,
  type ConsumeOptions,
  type EnqueueOptions,
  type ListJobsOptions,
  type ListJobsResult,
  type PendingJob,
  type Queue,
  type QueueConsumer,
  type QueueStats,
  type QueueSubscription,
  type RecurringJobDetails,
  type ScheduleRecurringOptions,
} from "@checkstack/queue-api";
import { extractErrorMessage, type ConnectionTestOutcome } from "@checkstack/common";
import { humanizeQueueName } from "@checkstack/queue-api/host";
import { rootLogger } from "../logger";

/** A consumer, kept so it can be applied to the next backend too. */
interface StoredSubscription<T> {
  consumer: QueueConsumer<T>;
  options: ConsumeOptions;
  /** Its handle on the current backend. */
  active?: QueueSubscription;
}

type KnownSchedule<T> = RecurringJobDetails<T> & {
  /** When it was made here or read from the backend. */
  readAt: number;
};

/** How long a switch of the backend waits for running handlers. */
const DRAIN_LIMIT_MS = 30_000;

/** How long the details of a schedule are used before they are read again. */
const SCHEDULE_REFRESH_MS = 10 * 60_000;

/** What {@link QueueProxy.replaceDelegate} took over from the old backend. */
export interface ReplacedDelegate {
  migratedRecurringJobs: number;
  movedJobs: number;
  /**
   * What did not move, for the person who switched: each names the job in the
   * words of the job list. The ids are in the log.
   */
  warnings: string[];
}

/**
 * QueueProxy wraps a real queue implementation and provides:
 * - Stable reference that survives backend switches
 * - Automatic subscription replay when backend changes
 * - Hand-over of schedules and waiting jobs to the new backend
 * - The same option checks for every backend
 */
export class QueueProxy<T = unknown> implements Queue<T> {
  private delegate: Queue<T> | undefined = undefined;
  private readonly subscriptions = new Set<StoredSubscription<T>>();
  /**
   * The schedules made through this proxy or last seen on the backend, for when
   * the backend cannot be asked: it is gone, or it lost its data.
   */
  private readonly schedules = new Map<string, KnownSchedule<T>>();
  /** Schedules changed through this proxy since the last switch began. */
  private readonly changedSchedules = new Set<string>();
  /** The data of the current backend, see {@link watchSchedules}. */
  private knownStorageId: string | undefined;
  private readonly pendingOperations = new Set<Promise<unknown>>();
  private stopped = false;
  /** Stored consumers that failed to start on the current delegate. */
  private readonly failedSubscriptions = new Set<StoredSubscription<T>>();
  /** Set while the delegate changes: operations wait for the new one. */
  private replacing: Promise<void> | undefined;
  /** Set while the new queue starts next to an old one that is not stopped. */
  private waitForOldQueue = false;
  /** Old queues that still finish their jobs. */
  private readonly drains = new Set<Promise<void>>();
  private readonly drainLimitMs: number;
  /** Set while the backend is gone: why every operation fails. */
  private detachedReason: string | undefined;
  private readonly name: string;
  private readonly whenBackendReady: () => Promise<void> | void;
  private readonly labelOf: (args: { scheduleId?: string }) => string;

  constructor({
    name,
    whenBackendReady = () => {},
    labelOf = () => humanizeQueueName({ queue: name }),
    drainLimitMs = DRAIN_LIMIT_MS,
  }: {
    name: string;
    /** The name people know a job of this queue by, or the one schedule's. */
    labelOf?: (args: { scheduleId?: string }) => string;
    /**
     * The backend being loaded right now, if any. A plugin that uses a queue
     * in `init` waits for it.
     */
    whenBackendReady?: () => Promise<void> | void;
    /** How long a switch waits for the handlers of the old backend. */
    drainLimitMs?: number;
  }) {
    this.name = name;
    this.whenBackendReady = whenBackendReady;
    this.labelOf = labelOf;
    this.drainLimitMs = drainLimitMs;
  }

  /** Use `queue` from now on, and start every stored consumer on it. */
  async attach({ queue }: { queue: Queue<T> }): Promise<void> {
    this.delegate = queue;
    this.stopped = false;
    this.detachedReason = undefined;
    this.knownStorageId = undefined;
    this.failedSubscriptions.clear();
    for (const subscription of this.subscriptions) {
      subscription.active = undefined;
    }
    let failure: { error: unknown } | undefined;
    for (const subscription of this.subscriptions) {
      try {
        await this.activate({ subscription });
      } catch (error) {
        this.failedSubscriptions.add(subscription);
        failure ??= { error };
      }
    }
    if (failure) throw failure.error;
  }

  /** Try the consumers again that did not start in {@link attach}. */
  async startFailedConsumers(): Promise<void> {
    for (const subscription of this.failedSubscriptions) {
      if (this.subscriptions.has(subscription)) {
        await this.activate({ subscription });
      }
      this.failedSubscriptions.delete(subscription);
    }
  }

  /**
   * Move to another backend, or to the same one with another configuration.
   * With `sameStorage` the new queue finds every job and schedule where the old
   * one left it; otherwise they are handed over. Problems with the OLD backend
   * become warnings: it may be the reason for the switch.
   *
   * New operations go to the new queue at once. A handler that still runs on
   * the old one may enqueue on this very queue before it finishes, so nothing
   * here may keep operations waiting for handlers. For the same reason the
   * caller waits for them only up to `drainLimitMs`; the rest happens later.
   */
  async replaceDelegate({
    create,
    sameStorage,
  }: {
    create: () => Queue<T>;
    sameStorage: boolean;
  }): Promise<ReplacedDelegate> {
    await this.replacing;
    this.changedSchedules.clear();
    const swap = this.swapDelegate({ create, sameStorage });
    this.replacing = swap.then(
      () => {},
      () => {},
    );
    let swapped: Awaited<typeof swap>;
    try {
      swapped = await swap;
    } finally {
      this.replacing = undefined;
    }
    const { old, next, startError } = swapped;
    const result: ReplacedDelegate = {
      migratedRecurringJobs: 0,
      movedJobs: 0,
      warnings: [],
    };
    if (!old) {
      if (startError !== undefined) throw startError;
      return result;
    }

    const finished = this.finishOld({ old, next, sameStorage, result });
    const drain: Promise<void> = finished.finally(() => {
      this.drains.delete(drain);
    });
    this.drains.add(drain);
    // They need the old queue gone, see `activate`.
    this.startInstanceGroupsLater();

    let timer: ReturnType<typeof setTimeout> | undefined;
    const inTime = await Promise.race([
      drain.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), this.drainLimitMs);
      }),
    ]);
    clearTimeout(timer);
    if (startError !== undefined) throw startError;
    if (!inTime) {
      const warning = `"${this.labelOf({})}" still finishes jobs on the old queue${sameStorage ? "" : ". What waits there moves when they are done"}.`;
      rootLogger.warn(`Queue '${this.name}': ${warning}`);
      result.warnings.push(warning);
    }
    return { ...result, warnings: [...result.warnings] };
  }

  /** Point every new operation, and the shared consumers, at a new queue. */
  private async swapDelegate({
    create,
    sameStorage,
  }: {
    create: () => Queue<T>;
    sameStorage: boolean;
  }): Promise<{
    old: Queue<T> | undefined;
    next: Queue<T>;
    /** Why the consumers did not all start; the old queue ends either way. */
    startError?: unknown;
  }> {
    // These have reached the old backend and are short; handlers are not in here.
    await Promise.allSettled(this.pendingOperations);
    const old = this.delegate;
    const next = create();
    this.waitForOldQueue = old !== undefined && sameStorage;
    try {
      await this.attach({ queue: next });
      return { old, next };
    } catch (startError) {
      return { old, next, startError };
    } finally {
      this.waitForOldQueue = false;
    }
  }

  /** Take over what the old queue holds and stop it. Never rejects. */
  private async finishOld({
    old,
    next,
    sameStorage,
    result,
  }: {
    old: Queue<T>;
    next: Queue<T>;
    sameStorage: boolean;
    result: ReplacedDelegate;
  }): Promise<void> {
    const attempt = async ({
      what,
      id,
      run,
    }: {
      /** What did not work, in the names people know. */
      what: string;
      /** The schedule it is about, for the log only. */
      id?: string;
      run: () => Promise<void>;
    }): Promise<boolean> => {
      try {
        await run();
        return true;
      } catch (error) {
        const warning = `${what}: ${extractErrorMessage(error)}`;
        rootLogger.error(
          `Queue '${this.name}'${id === undefined ? "" : `, schedule '${id}'`}: ${warning}`,
        );
        result.warnings.push(warning);
        return false;
      }
    };

    if (sameStorage) {
      await attempt({
        what: `"${this.labelOf({})}" could not be stopped on the old queue`,
        run: () => old.stop(),
      });
      return;
    }

    for (const schedule of await this.schedulesOf({ queue: old })) {
      const { jobId } = schedule;
      const label = this.labelOf({ scheduleId: jobId });
      const moved = await attempt({
        what: `The schedule of "${label}" could not be moved`,
        id: jobId,
        run: async () => {
          if (!this.changedSchedules.has(jobId)) {
            await next.scheduleRecurring({
              data: schedule.data,
              options: toScheduleOptions({ schedule }),
            });
          }
          // Changed or canceled on the new queue meanwhile: that is what counts.
          if (this.changedSchedules.has(jobId)) {
            await Promise.allSettled(this.pendingOperations);
            await this.applyKnownSchedule({ queue: next, jobId });
          }
          result.migratedRecurringJobs++;
        },
      });
      // It stays on the old queue: switching back finds it there.
      if (!moved) continue;
      await attempt({
        what: `The schedule of "${label}" could not be removed from the old queue`,
        id: jobId,
        run: () => old.cancelRecurring({ jobId }),
      });
    }
    await attempt({
      what: `Not every waiting job of "${this.labelOf({})}" could be moved`,
      run: async () => {
        await old.movePending({
          receive: async (job) => {
            // There may be a newer queue by the time a long job ends.
            await (this.delegate ?? next).importPending({ job });
            result.movedJobs++;
          },
        });
      },
    });
    await attempt({
      what: "could not stop it on the old backend",
      run: () => old.stop(),
    });
  }

  /** Make the schedule on `queue` what this process last asked for. */
  private async applyKnownSchedule({
    queue,
    jobId,
  }: {
    queue: Queue<T>;
    jobId: string;
  }): Promise<void> {
    const schedule = this.schedules.get(jobId);
    await (schedule
      ? queue.scheduleRecurring({
          data: schedule.data,
          options: toScheduleOptions({ schedule }),
        })
      : queue.cancelRecurring({ jobId }));
  }

  /**
   * Notice that the backend lost its data while this process kept running (a
   * Redis without a volume that was recreated, a failover to an empty replica)
   * and create the schedules again. Nothing else does: they are written once,
   * and the jobs that check them are schedules themselves.
   *
   * Call it on a timer. While the data is there it remembers what the backend
   * has, so that a schedule another instance made comes back too and one it
   * canceled does not. Returns how many schedules were restored.
   */
  async watchSchedules(): Promise<number> {
    const { delegate } = this;
    if (!delegate?.storageId || this.stopped || this.replacing) return 0;
    const now = Date.now();
    const known = new Map<string, KnownSchedule<T>>();
    for (const jobId of await delegate.listRecurringJobs()) {
      const before = this.schedules.get(jobId);
      if (before && now - before.readAt < SCHEDULE_REFRESH_MS) {
        known.set(jobId, before);
        continue;
      }
      const details = await delegate.getRecurringJobDetails({ jobId });
      if (details) known.set(jobId, { ...details, readAt: now });
    }
    // Read last: with the same id, everything above came from the same data.
    const storageId = await delegate.storageId();
    if (this.delegate !== delegate) return 0;
    if (this.knownStorageId === undefined || this.knownStorageId === storageId) {
      this.knownStorageId = storageId;
      for (const [jobId, schedule] of this.schedules) {
        // One made while this was reading is not in the list.
        if (!known.has(jobId) && schedule.readAt < now) this.schedules.delete(jobId);
      }
      for (const [jobId, schedule] of known) {
        const current = this.schedules.get(jobId);
        if (!current || current.readAt < schedule.readAt) {
          this.schedules.set(jobId, schedule);
        }
      }
      return 0;
    }

    let restored = 0;
    for (const [jobId, schedule] of this.schedules) {
      if (known.has(jobId)) continue;
      await delegate.scheduleRecurring({
        data: schedule.data,
        options: toScheduleOptions({ schedule: inPhase({ schedule }) }),
      });
      restored++;
    }
    // Only now: a restore that failed half way is tried again.
    this.knownStorageId = storageId;
    return restored;
  }

  private async schedulesOf({
    queue,
  }: {
    queue: Queue<T>;
  }): Promise<RecurringJobDetails<T>[]> {
    try {
      const schedules: RecurringJobDetails<T>[] = [];
      for (const jobId of await queue.listRecurringJobs()) {
        const details = await queue.getRecurringJobDetails({ jobId });
        if (details) schedules.push(details);
      }
      return schedules;
    } catch (error) {
      rootLogger.warn(
        `Queue '${this.name}': the old backend does not answer (${extractErrorMessage(error)}); using the schedules this process made.`,
      );
      return [...this.schedules.values()];
    }
  }

  /**
   * Stop and drop the delegate because its backend is gone (plugin
   * uninstalled). Stored subscriptions are kept so a later `attach` re-applies
   * them; until then every operation fails with `reason`.
   */
  async detach({ reason }: { reason: string }): Promise<void> {
    const delegate = this.delegate;
    this.detachedReason = reason;
    this.delegate = undefined;
    await Promise.allSettled(this.pendingOperations);
    await delegate?.stop();
  }

  /**
   * Get the underlying delegate for direct access (use sparingly)
   */
  getDelegate(): Queue<T> | undefined {
    return this.delegate;
  }

  private async ensureDelegate(): Promise<Queue<T>> {
    if (this.replacing) await this.replacing;
    if (!this.delegate && this.detachedReason === undefined) {
      await this.whenBackendReady();
    }
    if (this.detachedReason !== undefined) {
      throw new Error(
        `Queue '${this.name}' is unavailable. ${this.detachedReason}`,
      );
    }
    if (!this.delegate) {
      throw new Error(
        `Queue '${this.name}' has no backend: the active queue backend is not installed or its configuration was not loaded.`,
      );
    }
    if (this.stopped) {
      throw new Error(`Queue '${this.name}' has been stopped.`);
    }
    return this.delegate;
  }

  private async withDelegate<R>(
    run: (delegate: Queue<T>) => Promise<R>,
  ): Promise<R> {
    const delegate = await this.ensureDelegate();
    const operation = run(delegate);
    this.pendingOperations.add(operation);
    try {
      return await operation;
    } finally {
      this.pendingOperations.delete(operation);
    }
  }

  async enqueue({
    data,
    options,
  }: {
    data: T;
    options?: EnqueueOptions;
  }): Promise<string> {
    assertEnqueueOptions(options);
    return await this.withDelegate((delegate) =>
      delegate.enqueue({ data, options }),
    );
  }

  private async activate({
    subscription,
  }: {
    subscription: StoredSubscription<T>;
  }): Promise<void> {
    const { delegate } = this;
    if (!delegate) return;
    const { consumer, options } = subscription;
    // The old queue deletes the groups of this process when it stops, so on the
    // same storage the new one may only create them after that.
    if (
      options.groupLifetime === "instance" &&
      (this.waitForOldQueue || this.drains.size > 0)
    ) {
      return;
    }
    subscription.active = await delegate.consume({ consumer, options });
  }

  private startInstanceGroupsLater(): void {
    void Promise.allSettled(this.drains).then(async () => {
      for (const subscription of this.subscriptions) {
        if (subscription.active || this.drains.size > 0 || this.stopped) continue;
        try {
          await this.activate({ subscription });
        } catch (error) {
          rootLogger.error(
            `Queue '${this.name}': could not start consumer group '${subscription.options.consumerGroup}': ${extractErrorMessage(error)}`,
          );
        }
      }
    });
  }

  async consume({
    consumer,
    options,
  }: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<QueueSubscription> {
    assertConsumeOptions(options);
    if (this.stopped) {
      throw new Error(`Queue '${this.name}' has been stopped.`);
    }
    if (this.replacing) await this.replacing;
    const subscription: StoredSubscription<T> = { consumer, options };
    // Kept for the next backend; without one yet it starts on `attach`.
    this.subscriptions.add(subscription);
    await this.activate({ subscription });
    return {
      close: async (args) => {
        this.subscriptions.delete(subscription);
        await subscription.active?.close(args);
      },
    };
  }

  async scheduleRecurring({
    data,
    options,
  }: {
    data: T;
    options: ScheduleRecurringOptions;
  }): Promise<string> {
    assertRecurringOptions(options);
    this.changedSchedules.add(options.jobId);
    const jobId = await this.withDelegate((delegate) =>
      delegate.scheduleRecurring({ data, options }),
    );
    const { priority } = options;
    const readAt = Date.now();
    this.changedSchedules.add(jobId);
    this.schedules.set(
      jobId,
      options.cronPattern === undefined
        ? {
            jobId,
            data,
            priority,
            intervalSeconds: options.intervalSeconds,
            nextRunAt: new Date(readAt + (options.startDelay ?? 0) * 1000),
            readAt,
          }
        : {
            jobId,
            data,
            priority,
            cronPattern: options.cronPattern,
            timezone: options.timezone,
            readAt,
          },
    );
    return jobId;
  }

  async cancelRecurring({ jobId }: { jobId: string }): Promise<void> {
    this.schedules.delete(jobId);
    this.changedSchedules.add(jobId);
    await this.withDelegate((delegate) => delegate.cancelRecurring({ jobId }));
  }

  async listRecurringJobs(): Promise<string[]> {
    return await this.withDelegate((delegate) => delegate.listRecurringJobs());
  }

  async getRecurringJobDetails({
    jobId,
  }: {
    jobId: string;
  }): Promise<RecurringJobDetails<T> | undefined> {
    return await this.withDelegate((delegate) =>
      delegate.getRecurringJobDetails({ jobId }),
    );
  }

  async getInFlightCount(): Promise<number> {
    return await this.withDelegate((delegate) => delegate.getInFlightCount());
  }

  async testConnection(): Promise<ConnectionTestOutcome> {
    return await this.withDelegate((delegate) => delegate.testConnection());
  }

  async movePending(args: {
    receive: (job: PendingJob<T>) => Promise<void>;
  }): Promise<number> {
    return await this.withDelegate((delegate) => delegate.movePending(args));
  }

  async importPending(args: { job: PendingJob<T> }): Promise<void> {
    await this.withDelegate((delegate) => delegate.importPending(args));
  }

  async stop(): Promise<void> {
    this.stopped = true;
    await this.replacing;
    await Promise.allSettled(this.pendingOperations);
    await Promise.all([this.delegate?.stop(), ...this.drains]);
  }

  async getStats(): Promise<QueueStats> {
    return await this.withDelegate((delegate) => delegate.getStats());
  }

  async listJobs(opts: ListJobsOptions): Promise<ListJobsResult> {
    return await this.withDelegate((delegate) => delegate.listJobs(opts));
  }

  /**
   * Get subscription count (for testing/debugging)
   */
  getSubscriptionCount(): number {
    return this.subscriptions.size;
  }
}

/** The options that recreate a schedule, keeping the time of its next run. */
function toScheduleOptions({
  schedule,
}: {
  schedule: RecurringJobDetails;
}): ScheduleRecurringOptions {
  const { jobId, priority } = schedule;
  if (schedule.cronPattern !== undefined) {
    return {
      jobId,
      priority,
      cronPattern: schedule.cronPattern,
      timezone: schedule.timezone,
    };
  }
  const startDelay = schedule.nextRunAt
    ? Math.max(0, (schedule.nextRunAt.getTime() - Date.now()) / 1000)
    : undefined;
  return {
    jobId,
    priority,
    intervalSeconds: schedule.intervalSeconds,
    ...(startDelay === undefined ? {} : { startDelay }),
  };
}

/**
 * The schedule with its next run in the future, at the times it always had. All
 * overdue ones would run at the same moment otherwise.
 */
function inPhase<T>({
  schedule,
}: {
  schedule: RecurringJobDetails<T>;
}): RecurringJobDetails<T> {
  const { nextRunAt, intervalSeconds } = schedule;
  if (nextRunAt === undefined || intervalSeconds === undefined) return schedule;
  const intervalMs = intervalSeconds * 1000;
  const behindMs = Date.now() - nextRunAt.getTime();
  if (behindMs < 0 || intervalMs <= 0) return schedule;
  const missed = Math.floor(behindMs / intervalMs) + 1;
  return { ...schedule, nextRunAt: new Date(nextRunAt.getTime() + missed * intervalMs) };
}
