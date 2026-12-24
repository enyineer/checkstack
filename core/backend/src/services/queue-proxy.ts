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
   * The schedules made through this proxy. Only used when the old backend
   * cannot be asked for its schedules (it is gone) while a new one takes over.
   */
  private readonly schedules = new Map<string, RecurringJobDetails<T>>();
  private readonly pendingOperations = new Set<Promise<unknown>>();
  private stopped = false;
  /** Set while one backend is being replaced: operations wait for the new one. */
  private replacing: Promise<unknown> | undefined;
  /** Set while the backend is gone: why every operation fails. */
  private detachedReason: string | undefined;
  private readonly name: string;
  private readonly whenBackendReady: () => Promise<void> | void;
  private readonly labelOf: (args: { scheduleId?: string }) => string;

  constructor({
    name,
    whenBackendReady = () => {},
    labelOf = () => humanizeQueueName({ queue: name }),
  }: {
    name: string;
    /** The name people know a job of this queue by, or the one schedule's. */
    labelOf?: (args: { scheduleId?: string }) => string;
    /**
     * The backend being loaded right now, if any. A plugin that uses a queue
     * in `init` waits for it.
     */
    whenBackendReady?: () => Promise<void> | void;
  }) {
    this.name = name;
    this.whenBackendReady = whenBackendReady;
    this.labelOf = labelOf;
  }

  /** Use `queue` from now on, and start every stored consumer on it. */
  async attach({ queue }: { queue: Queue<T> }): Promise<void> {
    this.delegate = queue;
    this.stopped = false;
    this.detachedReason = undefined;
    for (const subscription of this.subscriptions) {
      subscription.active = undefined;
      await this.activate({ subscription });
    }
  }

  /**
   * Move to another backend, or to the same one with another configuration.
   * With `sameStorage` the new queue finds every job and schedule where the old
   * one left it; otherwise they are handed over. Problems with the OLD backend
   * become warnings: it may be the reason for the switch.
   */
  async replaceDelegate({
    create,
    sameStorage,
  }: {
    create: () => Queue<T>;
    sameStorage: boolean;
  }): Promise<ReplacedDelegate> {
    const replacing = this.replaceNow({ create, sameStorage });
    this.replacing = replacing.catch(() => {});
    try {
      return await replacing;
    } finally {
      this.replacing = undefined;
    }
  }

  private async replaceNow({
    create,
    sameStorage,
  }: {
    create: () => Queue<T>;
    sameStorage: boolean;
  }): Promise<ReplacedDelegate> {
    const result: ReplacedDelegate = {
      migratedRecurringJobs: 0,
      movedJobs: 0,
      warnings: [],
    };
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

    await Promise.allSettled(this.pendingOperations);
    const old = this.delegate;
    if (!old) {
      await this.attach({ queue: create() });
      return result;
    }
    if (sameStorage) {
      // Stop first: the old queue would take this process's broadcast groups
      // with it when it stops.
      await attempt({
        what: `"${this.labelOf({})}" could not be stopped on the old queue`,
        run: () => old.stop(),
      });
      await this.attach({ queue: create() });
      return result;
    }

    const next = create();
    await this.attach({ queue: next });
    for (const schedule of await this.schedulesOf({ queue: old })) {
      const { jobId } = schedule;
      const label = this.labelOf({ scheduleId: jobId });
      const moved = await attempt({
        what: `The schedule of "${label}" could not be moved`,
        id: jobId,
        run: async () => {
          await next.scheduleRecurring({
            data: schedule.data,
            options: toScheduleOptions({ schedule }),
          });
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
            await next.importPending({ job });
            result.movedJobs++;
          },
        });
      },
    });
    await attempt({
      what: "could not stop it on the old backend",
      run: () => old.stop(),
    });
    return result;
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
    subscription.active = await delegate.consume({ consumer, options });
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
    const jobId = await this.withDelegate((delegate) =>
      delegate.scheduleRecurring({ data, options }),
    );
    const { priority } = options;
    this.schedules.set(
      jobId,
      options.cronPattern === undefined
        ? { jobId, data, priority, intervalSeconds: options.intervalSeconds }
        : { jobId, data, priority, cronPattern: options.cronPattern },
    );
    return jobId;
  }

  async cancelRecurring({ jobId }: { jobId: string }): Promise<void> {
    this.schedules.delete(jobId);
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
    await this.delegate?.stop();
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
    return { jobId, priority, cronPattern: schedule.cronPattern };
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
