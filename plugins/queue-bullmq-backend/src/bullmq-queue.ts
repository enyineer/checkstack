import {
  assertConsumeOptions,
  assertEnqueueOptions,
  assertRecurringOptions,
  isUnrecoverableJobError,
  type ConsumeOptions,
  type EnqueueOptions,
  type JobState,
  type JobSummary,
  type ListJobsOptions,
  type ListJobsResult,
  type PendingJob,
  type Queue,
  type QueueConsumer,
  type QueueStats,
  type QueueSubscription,
  type RecurringJobDetails,
  type ScheduleRecurringOptions,
  cronTimezone,
} from "@checkstack/queue-api";
import {
  DelayedError,
  Queue as BullQueue,
  UnrecoverableError,
  Worker,
  type Job,
  type JobType,
  type JobsOptions,
  type QueueOptions,
} from "bullmq";
import {
  extractErrorMessage,
  type ConnectionTestOutcome,
  type Logger,
} from "@checkstack/common";
import { z } from "zod";
import type { BullMQConfig } from "./plugin";
import { GroupRegistry, type ConsumerGroup } from "./group-registry";
import {
  INBOX_JOB_NAME,
  deliveryJobId,
  scheduleIdOf,
  fromBullPriority,
  groupQueueName,
  groupQueuePrefix,
  groupRegistryKey,
  heldJobsKey,
  moveLockKey,
  storageIdKey,
  toBullPriority,
} from "./keys";
import type { RedisConnectionPool, RedisConnections } from "./redis-connections";
import { TrackedWorker } from "./tracked-worker";
import { DAY, DEFAULT_TIMINGS, HOUR, SECOND, type BullMQTimings } from "./timings";

/** What the settings page can still show, and what bounds Redis' memory. */
const KEEP_COMPLETED = { age: HOUR / SECOND, count: 1000 };
export const KEEP_FAILED = { age: (7 * DAY) / SECOND, count: 5000 };

/** 2, 4, 8, ... seconds: `retryDelaySeconds` of the queue contract. */
const RETRY_BACKOFF = { type: "exponential", delay: 2 * SECOND };

/**
 * An inbox job must never be lost: routing it is retried for as long as it
 * takes. (Before 1.0 a pod ran the consumer directly on it; during a rolling
 * deploy such a pod retries this way, until a 1.0 pod routes the job.)
 */
const INBOX_JOB_OPTIONS = {
  attempts: 1_000_000,
  backoff: { type: "fixed", delay: SECOND },
  removeOnComplete: true,
  removeOnFail: KEEP_FAILED,
} satisfies JobsOptions;

/** Jobs a router moves to the group queues at the same time. */
const ROUTER_CONCURRENCY = 10;
/** Wait before routing a job again when it failed or no group exists. */
const ROUTER_RETRY_MS = SECOND;
/** Events are only read by BullMQ's `QueueEvents`, which nothing here uses. */
const MAX_EVENTS = 100;
const REGISTER_RETRY_MS = 2 * SECOND;
/** Wait for a due run before its schedule is updated. */
const RESCHEDULE_RETRY_MS = 2 * SECOND;
/** Jobs read at once while they are moved to another backend. */
const MOVE_BATCH = 500;
const MOVE_LOCK_MS = 60 * SECOND;

/** What a group queue's job carries: the caller's data and the public job id. */
const deliverySchema = z.object({
  id: z.string(),
  data: z.unknown(),
  /** The caller chose the id. */
  deduplicate: z.boolean().optional(),
  /** When the job was due (milliseconds), see `QueueJob.dueAt`. */
  dueAt: z.number(),
  /** Attempts made on another backend before the job was moved here. */
  attemptsBefore: z.number().int().optional(),
});
type Delivery = z.infer<typeof deliverySchema>;

/** A consumer group this process consumes. */
interface LocalGroup<T> {
  group: string;
  lifetime: ConsumerGroup["lifetime"];
  maxRetries: number;
  consumers: QueueConsumer<T>[];
  next: number;
  worker: TrackedWorker;
  closed: boolean;
}

/**
 * The BullMQ (Redis) queue backend.
 *
 * BullMQ gives a job to ONE worker of a queue, whatever group it belongs to, so
 * consumer groups are built on top (see `keys.ts` for the key layout):
 *
 * 1. `enqueue` and `scheduleRecurring` write to the inbox, one BullMQ command.
 *    A job is therefore stored for all groups or for none.
 * 2. On every pod that consumes the queue, a ROUTER worker takes due jobs out
 *    of the inbox and adds a copy to the queue of each registered group, with
 *    the group's retry settings. The inbox job is removed only after every copy
 *    is stored; a router that dies half way is run again and the copies it
 *    already added are recognized by their id.
 * 3. One worker per group and pod runs the consumers.
 *
 * Because releases before 1.0 used only the inbox, their jobs and schedules
 * simply are inbox jobs: the router delivers each of them once. An old and a new
 * pod that run at the same time both take jobs from the inbox, each job once.
 */
export class BullMQQueue<T = unknown> implements Queue<T> {
  readonly name: string;
  private readonly config: BullMQConfig;
  private readonly logger: Logger;
  private readonly timings: BullMQTimings;
  private readonly redis: RedisConnections;
  private readonly registry: GroupRegistry;
  private readonly onStopped: () => Promise<void>;

  private inboxQueue: BullQueue | undefined;
  private readonly groupQueues = new Map<string, BullQueue>();
  private readonly groups = new Map<string, LocalGroup<T>>();

  private router: TrackedWorker | undefined;
  private routerTimer: ReturnType<typeof setTimeout> | undefined;
  /** Set while held jobs wait for the groups to register; the latest start. */
  private settleDeadline: number | undefined;

  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private consumingSince = 0;
  /** Workers and group queues being closed in the background. */
  private readonly closing = new Set<Promise<void>>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  /** Set once this process no longer consumes. */
  private consumersStopped: Promise<void> | undefined;
  private stopping: Promise<void> | undefined;
  private stopped = false;

  constructor({
    name,
    config,
    logger,
    pool,
    timings,
    onStopped,
  }: {
    name: string;
    config: BullMQConfig;
    logger: Logger;
    pool: RedisConnectionPool;
    timings?: Partial<BullMQTimings>;
    onStopped?: () => Promise<void>;
  }) {
    this.name = name;
    this.config = config;
    this.logger = logger;
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.onStopped = onStopped ?? (async () => {});
    this.redis = pool.acquire({ config, logger });
    this.registry = new GroupRegistry({
      redis: this.redis.producer,
      key: groupRegistryKey({ keyPrefix: config.keyPrefix, queueName: name }),
    });
  }

  // ─── BullMQ handles ─────────────────────────────────────────────────────

  private openQueue({
    name,
    prefix,
    options,
  }: {
    name: string;
    prefix: string;
    options?: Partial<QueueOptions>;
  }): BullQueue {
    const queue = new BullQueue(name, {
      connection: this.redis.producer,
      prefix,
      // The handle must not fail for good when Redis is briefly gone while it
      // is created; the workers and `testConnection` check the version.
      skipVersionCheck: true,
      streams: { events: { maxLen: MAX_EVENTS } },
      ...options,
    });
    queue.on("error", (error) => this.logBullError({ error }));
    return queue;
  }

  private get inbox(): BullQueue {
    this.inboxQueue ??= this.openQueue({
      name: this.name,
      prefix: this.config.keyPrefix,
    });
    return this.inboxQueue;
  }

  private get groupPrefix(): string {
    return groupQueuePrefix({
      keyPrefix: this.config.keyPrefix,
      queueName: this.name,
    });
  }

  private groupQueue({ group }: { group: string }): BullQueue {
    let queue = this.groupQueues.get(group);
    if (!queue) {
      queue = this.openQueue({
        name: groupQueueName({ group }),
        prefix: this.groupPrefix,
      });
      this.groupQueues.set(group, queue);
    }
    return queue;
  }

  /** Connection problems are reported once per connection, by the pool. */
  private logBullError({ error }: { error: Error }): void {
    this.logger.debug(`Queue '${this.name}': ${error.message}`);
  }

  private async ready(): Promise<void> {
    if (this.stopped) throw new Error("Queue has been stopped");
    await this.redis.ensureReady();
  }

  private later({ ms, run }: { ms: number; run: () => void }) {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
    return timer;
  }

  private inBackground({ what, work }: { what: string; work: Promise<void> }) {
    const tracked: Promise<void> = this.attempt({ what, run: () => work }).finally(
      () => {
        this.closing.delete(tracked);
      },
    );
    this.closing.add(tracked);
  }

  /** Run a cleanup step; a failure is logged and never stops the rest. */
  private async attempt({
    what,
    run,
  }: {
    what: string;
    run: () => Promise<unknown>;
  }): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.warn(
        `Queue '${this.name}': ${what} failed: ${extractErrorMessage(error)}`,
      );
    }
  }

  // ─── Producing ──────────────────────────────────────────────────────────

  /**
   * Test the Redis connection by attempting a simple operation. A Redis that
   * cannot be reached is a failed outcome (the check completed), not an error.
   */
  async testConnection(): Promise<ConnectionTestOutcome> {
    const address = `${this.config.host}:${this.config.port}`;
    let probe: BullQueue | undefined;
    try {
      await this.ready();
      // Writes nothing, and refuses a Redis too old for BullMQ.
      probe = this.openQueue({
        name: this.name,
        prefix: this.config.keyPrefix,
        options: { skipVersionCheck: false, skipMetasUpdate: true },
      });
      await probe.getJobCounts();
      return { ok: true, message: `Connected to Redis at ${address}.` };
    } catch (error) {
      return {
        ok: false,
        message: `Cannot reach Redis at ${address}.`,
        details: extractErrorMessage(error),
      };
    } finally {
      await probe?.close();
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
    await this.ready();

    const { jobId, priority, startDelay } = options ?? {};
    if (jobId !== undefined && (await this.isPendingLegacyJob({ jobId }))) {
      return jobId;
    }
    const inboxJobId = crypto.randomUUID();
    await this.inbox.add(INBOX_JOB_NAME, data, {
      ...INBOX_JOB_OPTIONS,
      jobId: inboxJobId,
      priority: toBullPriority({ priority }),
      ...(startDelay ? { delay: Math.round(startDelay * SECOND) } : {}),
      // Deduplicate with BullMQ's own key and not through its job id: that one
      // stays taken for as long as the finished job is remembered, and refuses
      // `:` and integers.
      ...(jobId === undefined ? {} : { deduplication: { id: jobId } }),
    });
    return jobId ?? inboxJobId;
  }

  /**
   * Older releases stored the caller's id as the BullMQ job id. One that still
   * waits (a job with a long delay) must keep deduplicating after the upgrade.
   */
  private async isPendingLegacyJob({
    jobId,
  }: {
    jobId: string;
  }): Promise<boolean> {
    const state = await this.inbox.getJobState(jobId);
    return !["unknown", "completed", "failed"].includes(state);
  }

  // ─── Consuming ──────────────────────────────────────────────────────────

  async consume({
    consumer,
    options,
  }: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<QueueSubscription> {
    assertConsumeOptions(options);
    if (this.consumersStopped) throw new Error("Queue has been stopped");
    const {
      consumerGroup: group,
      groupLifetime: lifetime = "shared",
      maxRetries = 3,
    } = options;

    let local = this.groups.get(group);
    if (local) {
      local.consumers.push(consumer);
      local.maxRetries = maxRetries;
      local.lifetime = lifetime;
    } else {
      local = {
        group,
        lifetime,
        maxRetries,
        consumers: [consumer],
        next: 0,
        // Not started before the group is registered.
        worker: this.createGroupWorker({ group }),
        closed: false,
      };
      this.groups.set(group, local);
    }
    await this.activateGroup({ local });

    const state = local;
    return {
      close: async ({ deleteGroup = false } = {}) => {
        const index = state.consumers.indexOf(consumer);
        if (index !== -1) state.consumers.splice(index, 1);
        if (state.consumers.length > 0) return;
        await this.closeGroup({ local: state, deleteGroup });
      },
    };
  }

  /**
   * Register the group, then start its worker and the router. Redis may be down
   * while the platform boots: the registration is repeated until it succeeds
   * instead of failing the subscriber.
   */
  private async activateGroup({
    local,
  }: {
    local: LocalGroup<T>;
  }): Promise<void> {
    if (local.closed || this.consumersStopped) return;
    try {
      await this.ready();
      await this.prepareRouter();
      await this.registerGroup({ local });
    } catch (error) {
      if (local.closed || this.consumersStopped) return;
      this.logger.warn(
        `Queue '${this.name}': could not register consumer group '${local.group}' (${extractErrorMessage(error)}); trying again.`,
      );
      this.later({
        ms: REGISTER_RETRY_MS,
        run: () => void this.activateGroup({ local }),
      });
      return;
    }
    if (local.closed || this.consumersStopped) return;
    if (!local.worker.worker.isRunning()) {
      local.worker.worker.run().catch((error: unknown) => {
        this.logger.error(
          `Queue '${this.name}': the worker of group '${local.group}' stopped: ${extractErrorMessage(error)}`,
        );
      });
    }
    this.startRouter();
    this.startHeartbeat();
  }

  private leaseMs({
    lifetime,
  }: {
    lifetime: ConsumerGroup["lifetime"];
  }): number {
    return lifetime === "instance"
      ? this.timings.instanceLeaseMs
      : this.timings.sharedLeaseMs;
  }

  private async registerGroup({
    local,
  }: {
    local: LocalGroup<T>;
  }): Promise<void> {
    const isNew = await this.registry.register({
      group: local.group,
      lifetime: local.lifetime,
      maxRetries: local.maxRetries,
      leaseMs: this.leaseMs(local),
    });
    if (!isNew) return;
    // A pod that died while it discarded this group leaves its queue paused.
    const queue = this.groupQueue({ group: local.group });
    if (await queue.isPaused()) await queue.resume();
  }

  private createGroupWorker({ group }: { group: string }): TrackedWorker {
    const tracked = new TrackedWorker({
      backend: this.redis.workerBackend,
      name: groupQueueName({ group }),
      process: (job, token) => this.deliver({ group, job, token }),
      logger: this.logger,
      options: {
        autorun: false,
        connection: this.redis.worker,
        prefix: this.groupPrefix,
        concurrency: this.config.concurrency,
        // BullMQ renews the lock at half its duration while the handler runs,
        // so a long handler is fine. A pod that dies stops renewing; the
        // stalled check then hands the job to another pod, ONCE: a job that
        // takes down two pods is the cause, not the victim, and fails.
        lockDuration: this.timings.lockDurationMs,
        stalledInterval: this.timings.stalledIntervalMs,
        maxStalledCount: 1,
      },
    });
    tracked.worker.on("failed", (job, error) => {
      if (!job) return;
      const attempts = job.opts.attempts ?? 1;
      const final =
        error.name === "UnrecoverableError" || job.attemptsMade >= attempts;
      const message = `Queue '${this.name}': job ${job.id} of group '${group}' failed (run ${job.attemptsMade} of ${attempts}): ${error.message}`;
      if (final) this.logger.error(`${message}. It is not retried.`);
      else this.logger.debug(message);
    });
    return tracked;
  }

  /** Run one delivery with the next consumer of its group. */
  private async deliver({
    group,
    job,
    token,
  }: {
    group: string;
    job: Job<unknown>;
    token: string | undefined;
  }): Promise<void> {
    const local = this.groups.get(group);
    const consumer = local?.consumers[local.next++ % local.consumers.length];
    if (!consumer) {
      // Fetched while the last consumer was closed: leave it to another pod.
      await job.moveToDelayed(Date.now(), token);
      throw new DelayedError();
    }
    const delivery = deliverySchema.parse(job.data);
    try {
      await consumer({
        id: delivery.id,
        // Redis hands back untyped JSON. The consumer registered through
        // `env.registerWorker` / the event bus parses it with the payload
        // schema before any handler sees it.
        data: delivery.data as T,
        priority: fromBullPriority({
          bullPriority: job.opts.priority,
          jobName: job.name,
        }),
        timestamp: new Date(job.timestamp),
        dueAt: new Date(delivery.dueAt),
        attempts: job.attemptsMade + (delivery.attemptsBefore ?? 0),
      });
    } catch (error) {
      // A job that can never succeed (malformed persisted data) goes straight
      // to `failed`: BullMQ skips the remaining attempts.
      if (isUnrecoverableJobError(error)) {
        throw new UnrecoverableError(error.message);
      }
      // BullMQ stores the message of an error; a thrown string has none.
      throw typeof error === "object"
        ? error
        : new Error(extractErrorMessage(error));
    }
  }

  private async closeGroup({
    local,
    deleteGroup,
  }: {
    local: LocalGroup<T>;
    deleteGroup: boolean;
  }): Promise<void> {
    const { group } = local;
    const wasOpen = !local.closed;
    local.closed = true;
    if (this.groups.get(group) === local) this.groups.delete(group);
    if (this.groups.size === 0) this.closeRouter();

    // After the queue stopped, its groups are already settled.
    if (this.consumersStopped) return;
    const discard = deleteGroup || (wasOpen && local.lifetime === "instance");
    if (!wasOpen && !discard) return;
    this.inBackground({
      what: `closing consumer group '${group}'`,
      work: (async () => {
        if (discard && !this.groups.has(group)) {
          await this.ready();
          await this.registry.remove({ group });
        }
        // Waits for the running handler, which may be the caller.
        await local.worker.close();
        if (discard) await this.discardGroupQueue({ group });
      })(),
    });
  }

  /** Delete a group's jobs, unless the group was registered again meanwhile. */
  private async discardGroupQueue({ group }: { group: string }): Promise<void> {
    const groups = await this.registry.list();
    if (groups.some((entry) => entry.group === group && !entry.expired)) return;
    await this.groupQueue({ group }).obliterate({ force: true });
  }

  // ─── Routing ────────────────────────────────────────────────────────────

  /**
   * The first group of a queue finds the jobs that were held until now - after
   * an upgrade from a release without groups, everything that was queued. More
   * groups are about to register while the platform boots, and they should get
   * those jobs too, so the router then waits until no group was added for a
   * moment.
   */
  private async prepareRouter(): Promise<void> {
    if (this.router || this.settleDeadline !== undefined) return;
    const held = await this.holdsJobsForMoreGroups();
    this.settleDeadline ??= held
      ? Date.now() + 12 * this.timings.backlogSettleMs
      : 0;
  }

  /**
   * Whether jobs wait here for groups that are still to register. Shared by all
   * pods and not only judged by the registered groups: when two pods start
   * together, or one died halfway through its boot, some groups are registered
   * and the others would never get these jobs.
   */
  private async holdsJobsForMoreGroups(): Promise<boolean> {
    // In this order: the mark is set before the first group registers.
    const groups = await this.registry.list();
    if (groups.length > 0) {
      return (await this.redis.producer.exists(this.heldJobsKey)) === 1;
    }
    const counts = await this.inbox.getJobCounts(
      "waiting",
      "prioritized",
      "delayed",
    );
    if (!Object.values(counts).some((count) => count > 0)) return false;
    await this.redis.producer.set(this.heldJobsKey, "1");
    return true;
  }

  private get heldJobsKey(): string {
    return heldJobsKey({
      keyPrefix: this.config.keyPrefix,
      queueName: this.name,
    });
  }

  private cancelRouterTimer(): void {
    if (!this.routerTimer) return;
    clearTimeout(this.routerTimer);
    this.timers.delete(this.routerTimer);
    this.routerTimer = undefined;
  }

  private startRouter(): void {
    if (this.router || this.consumersStopped) return;
    this.cancelRouterTimer();
    const remaining = (this.settleDeadline ?? 0) - Date.now();
    if (remaining > 0) {
      this.routerTimer = this.later({
        ms: Math.min(remaining, this.timings.backlogSettleMs),
        run: () => {
          this.routerTimer = undefined;
          this.settleDeadline = 0;
          if (this.groups.size === 0 || this.consumersStopped) return;
          this.startRouter();
          // From here on a pod that starts finds every group registered.
          void this.attempt({
            what: "handing out the jobs that were held",
            run: () => this.redis.producer.del(this.heldJobsKey),
          });
        },
      });
      return;
    }
    this.router = new TrackedWorker({
      backend: this.redis.workerBackend,
      name: this.name,
      process: (job, token) => this.route({ job, token }),
      logger: this.logger,
      options: {
        connection: this.redis.worker,
        prefix: this.config.keyPrefix,
        concurrency: ROUTER_CONCURRENCY,
        lockDuration: this.timings.lockDurationMs,
        stalledInterval: this.timings.stalledIntervalMs,
        // Routing cannot take a pod down: never give up on a job because the
        // pods around it kept being restarted.
        maxStalledCount: 1000,
        // For the jobs of older releases, which carry no such options.
        removeOnComplete: { count: 0 },
        removeOnFail: KEEP_FAILED,
      },
    });
  }

  private closeRouter(): void {
    this.cancelRouterTimer();
    const { router } = this;
    if (!router) return;
    this.router = undefined;
    this.inBackground({ what: "closing the router", work: router.close() });
  }

  /** Copy one inbox job into the queue of every registered group. */
  private async route({
    job,
    token,
  }: {
    job: Job<unknown>;
    token: string | undefined;
  }): Promise<void> {
    try {
      const known = await this.registry.list();
      const groups = known.filter(
        // A shared group outlives its lease until it is removed: after a long
        // downtime its pods may just not have started yet.
        (entry) => entry.lifetime === "shared" || !entry.expired,
      );
      if (groups.length > 0) {
        const { delivery, options } = this.deliveryOf({ job });
        await Promise.all(
          groups.map((group) => this.addDelivery({ group, delivery, options })),
        );
        return;
      }
    } catch (error) {
      this.logger.warn(
        `Queue '${this.name}': could not hand job ${job.id} to its consumer groups (${extractErrorMessage(error)}); trying again.`,
      );
    }
    await job.moveToDelayed(Date.now() + ROUTER_RETRY_MS, token);
    throw new DelayedError();
  }

  /** What an inbox job, of this release or an older one, means to a consumer. */
  private deliveryOf({ job }: { job: Job<unknown> }): {
    delivery: Delivery;
    options: { jobId: string; timestamp: number; priority: number };
  } {
    const inboxJobId = job.id!;
    const isRecurring = job.repeatJobKey !== undefined;
    // The id the caller chose. Older releases stored it as the job id; an id
    // BullMQ made up is a number.
    const callerId =
      job.opts.deduplication?.id ??
      (job.name !== INBOX_JOB_NAME && !isRecurring && !/^\d+$/.test(inboxJobId)
        ? inboxJobId
        : undefined);
    return {
      delivery: {
        id: callerId ?? inboxJobId,
        data: job.data,
        dueAt: job.timestamp + (job.opts.delay ?? 0),
        ...(callerId === undefined ? {} : { deduplicate: true }),
      },
      options: {
        jobId: deliveryJobId({ inboxJobId }),
        // A recurring run is created one interval ahead; it is "from" the time
        // it was due.
        timestamp: isRecurring
          ? job.timestamp + (job.opts.delay ?? 0)
          : job.timestamp,
        priority: fromBullPriority({
          bullPriority: job.opts.priority,
          jobName: job.name,
        }),
      },
    };
  }

  private async addDelivery({
    group,
    delivery,
    options,
  }: {
    group: Pick<ConsumerGroup, "group" | "lifetime" | "maxRetries">;
    delivery: Delivery;
    options: {
      jobId: string;
      timestamp: number;
      priority: number;
      delay?: number;
    };
  }): Promise<void> {
    await this.groupQueue({ group: group.group }).add(INBOX_JOB_NAME, delivery, {
      ...options,
      priority: toBullPriority({ priority: options.priority }),
      // A copy that arrives while the group runs the same id becomes one
      // follow-up run instead of being dropped.
      ...(delivery.deduplicate
        ? { deduplication: { id: delivery.id, keepLastIfActive: true } }
        : {}),
      attempts: Math.max(1, group.maxRetries + 1 - (delivery.attemptsBefore ?? 0)),
      backoff: RETRY_BACKOFF,
      stackTraceLimit: 1,
      removeOnComplete: KEEP_COMPLETED,
      removeOnFail: group.lifetime === "instance" ? KEEP_COMPLETED : KEEP_FAILED,
    });
  }

  // ─── Leases ─────────────────────────────────────────────────────────────

  private startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.consumingSince = Date.now();
    let running = false;
    this.heartbeatTimer = setInterval(() => {
      if (running) return;
      running = true;
      void this.heartbeat()
        .catch((error: unknown) => {
          this.logger.debug(
            `Queue '${this.name}': maintenance failed: ${extractErrorMessage(error)}`,
          );
        })
        .finally(() => {
          running = false;
        });
    }, this.timings.heartbeatMs);
  }

  private async heartbeat(): Promise<void> {
    await this.ready();
    for (const local of this.groups.values()) {
      if (!local.closed) await this.registerGroup({ local });
    }
    await this.forgetExpiredGroups();
  }

  private async forgetExpiredGroups(): Promise<void> {
    const mayForgetShared =
      Date.now() - this.consumingSince >= this.timings.settledAfterMs;
    const groups = await this.registry.list();
    for (const { group, lifetime, expired } of groups) {
      if (!expired || this.groups.has(group)) continue;
      if (lifetime === "shared" && !mayForgetShared) continue;
      this.logger.debug(
        `Queue '${this.name}': consumer group '${group}' expired; discarding its jobs.`,
      );
      // The registration goes last: a pod that dies in between leaves it for
      // the next one instead of leaking the jobs.
      await this.groupQueue({ group }).obliterate({ force: true });
      await this.registry.removeExpired({ group });
    }
    // Other pods' instance groups come and go with every deploy.
    const live = new Set(groups.map((entry) => entry.group));
    for (const [group, queue] of this.groupQueues) {
      if (live.has(group) || this.groups.has(group)) continue;
      this.groupQueues.delete(group);
      await queue.close();
    }
  }

  // ─── Recurring schedules ────────────────────────────────────────────────

  async scheduleRecurring({
    data,
    options,
  }: {
    data: T;
    options: ScheduleRecurringOptions;
  }): Promise<string> {
    assertRecurringOptions(options);
    await this.ready();

    const { jobId, priority, startDelay, cronPattern, intervalSeconds } = options;
    const existing = await this.inbox.getJobScheduler(jobId);
    const sameSchedule =
      existing !== undefined &&
      existing.name === INBOX_JOB_NAME &&
      (cronPattern === undefined
        ? existing.every === Math.round((intervalSeconds ?? 0) * SECOND)
        : existing.pattern === cronPattern &&
          // A schedule written before zones existed has none: it is rewritten.
          existing.tz === cronTimezone(options));
    if (
      sameSchedule &&
      existing.template?.opts?.priority === toBullPriority({ priority }) &&
      JSON.stringify(existing.template?.data) === JSON.stringify(data)
    ) {
      return jobId;
    }
    // BullMQ replaces the next run when it updates a schedule, and for a cron
    // pattern that is the next match AFTER now: a run that is due this moment and
    // waits for a router would be dropped. Let it go out first.
    if (
      existing?.pattern !== undefined &&
      existing.pattern === cronPattern &&
      (existing.next ?? 0) <= Date.now() &&
      (await this.inbox.getJobState(`repeat:${jobId}:${existing.next}`)) !==
        "unknown"
    ) {
      this.updateScheduleLater({ data, options });
      return jobId;
    }
    // An upsert that keeps the interval keeps the time of the next run, so N
    // pods scheduling at boot neither add runs nor move them. `startDate` pins
    // the FIRST run, and with it the phase of the whole schedule: callers
    // spread many equal intervals by a different `startDelay` each.
    try {
      await this.inbox.upsertJobScheduler(
        jobId,
        cronPattern === undefined
          ? {
              every: Math.round((intervalSeconds ?? 0) * SECOND),
              ...(startDelay
                ? { startDate: Date.now() + Math.round(startDelay * SECOND) }
                : {}),
            }
          : { pattern: cronPattern, tz: cronTimezone(options) },
        {
          name: INBOX_JOB_NAME,
          data,
          opts: { ...INBOX_JOB_OPTIONS, priority: toBullPriority({ priority }) },
        },
      );
    } catch (error) {
      // The due run left for the consumers between the check and here, and still
      // holds the id BullMQ wants for the next one.
      if (!/job ID already exists/i.test(extractErrorMessage(error))) throw error;
      this.updateScheduleLater({ data, options });
    }
    return jobId;
  }

  /** How often each schedule was canceled here. */
  private readonly cancellations = new Map<string, number>();

  private updateScheduleLater(args: {
    data: T;
    options: ScheduleRecurringOptions;
  }): void {
    const cancellations = this.cancellations.get(args.options.jobId);
    this.later({
      ms: RESCHEDULE_RETRY_MS,
      run: () => {
        if (this.stopped || this.stopping) return;
        // Canceled since: the update must not bring the schedule back.
        if (this.cancellations.get(args.options.jobId) !== cancellations) return;
        this.inBackground({
          what: `updating the schedule '${args.options.jobId}'`,
          work: this.scheduleRecurring(args).then(() => {}),
        });
      },
    });
  }

  async cancelRecurring({ jobId }: { jobId: string }): Promise<void> {
    await this.ready();
    this.cancellations.set(jobId, (this.cancellations.get(jobId) ?? 0) + 1);
    const scheduler = await this.inbox.getJobScheduler(jobId);
    await this.inbox.removeJobScheduler(jobId);
    // BullMQ removes the next run only while it is delayed, not when it is due
    // and waits for a router.
    if (scheduler?.next) {
      await this.inbox.remove(`repeat:${jobId}:${scheduler.next}`);
    }
  }

  async listRecurringJobs(): Promise<string[]> {
    await this.ready();
    const schedulers = await this.inbox.getJobSchedulers();
    return schedulers.map((scheduler) => scheduler.key);
  }

  async getRecurringJobDetails({
    jobId,
  }: {
    jobId: string;
  }): Promise<RecurringJobDetails<T> | undefined> {
    await this.ready();
    const scheduler = await this.inbox.getJobScheduler(jobId);
    if (!scheduler) return undefined;

    const details = {
      jobId,
      data: scheduler.template?.data as T,
      priority: fromBullPriority({
        bullPriority: scheduler.template?.opts?.priority,
        jobName: scheduler.name,
      }),
      nextRunAt: scheduler.next ? new Date(scheduler.next) : undefined,
    };
    return scheduler.pattern
      ? {
          ...details,
          cronPattern: scheduler.pattern,
          ...(scheduler.tz ? { timezone: scheduler.tz } : {}),
        }
      : { ...details, intervalSeconds: (scheduler.every ?? 0) / SECOND };
  }

  async storageId(): Promise<string> {
    await this.ready();
    const { producer } = this.redis;
    const key = storageIdKey({ keyPrefix: this.config.keyPrefix });
    // Two commands: `SET` takes `NX` and `GET` together only from Redis 7 on.
    await producer.set(key, crypto.randomUUID(), "NX");
    const id = await producer.get(key);
    if (!id) throw new Error("Redis did not keep the id of its data.");
    return id;
  }

  // ─── Switching to another backend ───────────────────────────────────────

  async movePending({
    receive,
  }: {
    receive: (job: PendingJob<T>) => Promise<void>;
  }): Promise<number> {
    await this.stopConsumers();
    await this.ready();
    const release = await this.lockMove();
    try {
      const groups = await this.registry.list();
      let moved = await this.moveQueue({
        queue: this.inbox,
        prefix: this.config.keyPrefix,
        consumerGroup: undefined,
        receive,
      });
      for (const { group, lifetime } of groups) {
        if (lifetime === "instance") continue;
        moved += await this.moveQueue({
          queue: this.groupQueue({ group }),
          prefix: this.groupPrefix,
          consumerGroup: group,
          receive,
        });
      }
      return moved;
    } finally {
      await release();
    }
  }

  /** Every pod moves when the backend changes; they take turns per queue. */
  private async lockMove(): Promise<() => Promise<void>> {
    const { producer } = this.redis;
    const key = moveLockKey({
      keyPrefix: this.config.keyPrefix,
      queueName: this.name,
    });
    const owner = crypto.randomUUID();
    while (
      (await producer.set(key, owner, "PX", MOVE_LOCK_MS, "NX")) !== "OK"
    ) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    const renew = setInterval(() => {
      producer.pexpire(key, MOVE_LOCK_MS).catch(() => {});
    }, MOVE_LOCK_MS / 3);
    return async () => {
      clearInterval(renew);
      if ((await producer.get(key)) === owner) await producer.del(key);
    };
  }

  private async moveQueue({
    queue,
    prefix,
    consumerGroup,
    receive,
  }: {
    queue: BullQueue;
    prefix: string;
    consumerGroup: string | undefined;
    receive: (job: PendingJob<T>) => Promise<void>;
  }): Promise<number> {
    let moved = 0;
    const hand = async ({
      job,
      availableAt,
    }: {
      job: Job<unknown>;
      availableAt?: Date;
    }) => {
      await receive(this.pendingJobOf({ job, consumerGroup, availableAt }));
      moved++;
    };

    // Jobs that are not due yet.
    for (let start = 0; ; ) {
      const jobs = await queue.getJobs(
        ["delayed"],
        start,
        start + MOVE_BATCH - 1,
        true,
      );
      if (jobs.length === 0) break;
      for (const job of jobs) {
        // The next run of a schedule; schedules are moved on their own.
        if (!job || job.repeatJobKey !== undefined) {
          start++;
          continue;
        }
        await hand({ job, availableAt: dueAt({ job }) });
        await queue.remove(job.id!);
      }
    }

    // Jobs that are due, including any that became due meanwhile. Claimed like a
    // worker does: a pod that still runs on this backend for a moment never
    // processes the same job, and a claim whose pod dies is released again.
    const claimer = new Worker(queue.name, undefined, {
      autorun: false,
      connection: this.redis.worker,
      prefix,
      lockDuration: this.timings.lockDurationMs,
    }, this.redis.workerBackend);
    claimer.on("error", (error) => this.logBullError({ error }));
    try {
      const token = crypto.randomUUID();
      for (;;) {
        const job = await claimer.getNextJob(token, { block: false });
        if (!job) break;
        try {
          await hand({ job });
        } catch (error) {
          await job.moveToWait(token);
          throw error;
        }
        await job.moveToCompleted(undefined, token, false);
      }
    } finally {
      await claimer.close();
    }
    return moved;
  }

  private pendingJobOf({
    job,
    consumerGroup,
    availableAt,
  }: {
    job: Job<unknown>;
    consumerGroup: string | undefined;
    availableAt: Date | undefined;
  }): PendingJob<T> {
    const { delivery, options } =
      consumerGroup === undefined
        ? this.deliveryOf({ job })
        : {
            delivery: deliverySchema.parse(job.data),
            options: {
              timestamp: job.timestamp,
              priority: fromBullPriority({
                bullPriority: job.opts.priority,
                jobName: job.name,
              }),
            },
          };
    return {
      id: delivery.id,
      deduplicate: delivery.deduplicate === true,
      data: delivery.data as T,
      priority: options.priority,
      timestamp: new Date(options.timestamp),
      dueAt: new Date(delivery.dueAt),
      attempts:
        consumerGroup === undefined
          ? 0
          : job.attemptsMade + (delivery.attemptsBefore ?? 0),
      ...(availableAt === undefined ? {} : { availableAt }),
      ...(consumerGroup === undefined ? {} : { consumerGroup }),
    };
  }

  async importPending({ job }: { job: PendingJob<T> }): Promise<void> {
    await this.ready();
    const now = Date.now();
    const dueInMs = Math.max(0, (job.availableAt?.getTime() ?? 0) - now);
    if (job.consumerGroup === undefined) {
      // BullMQ counts the delay from the job's timestamp, and so does `dueAt`.
      const timestamp = dueInMs > 0 ? now : job.dueAt.getTime();
      await this.inbox.add(INBOX_JOB_NAME, job.data, {
        ...INBOX_JOB_OPTIONS,
        jobId: job.deduplicate
          ? crypto.randomUUID()
          : deliveryJobId({ inboxJobId: job.id }),
        timestamp,
        priority: toBullPriority({ priority: job.priority }),
        ...(dueInMs > 0 ? { delay: dueInMs } : {}),
        ...(job.deduplicate ? { deduplication: { id: job.id } } : {}),
      });
      return;
    }
    const group = job.consumerGroup;
    const known = await this.registry.list();
    const registered = known.find((entry) => entry.group === group);
    if (!registered) {
      // Its consumer starts later (or on another pod): keep the job for it.
      await this.registry.register({
        group,
        lifetime: "shared",
        maxRetries: 3,
        leaseMs: this.timings.sharedLeaseMs,
      });
    }
    await this.addDelivery({
      group: registered ?? { group, lifetime: "shared", maxRetries: 3 },
      delivery: {
        id: job.id,
        data: job.data,
        dueAt: job.dueAt.getTime(),
        ...(job.deduplicate ? { deduplicate: true } : {}),
        ...(job.attempts > 0 ? { attemptsBefore: job.attempts } : {}),
      },
      options: {
        jobId: deliveryJobId({
          inboxJobId: job.deduplicate ? crypto.randomUUID() : job.id,
        }),
        timestamp: dueInMs > 0 ? now : job.timestamp.getTime(),
        priority: job.priority,
        ...(dueInMs > 0 ? { delay: dueInMs } : {}),
      },
    });
  }

  // ─── Statistics ─────────────────────────────────────────────────────────

  async getInFlightCount(): Promise<number> {
    const stats = await this.getStats();
    return stats.processing;
  }

  async getStats(): Promise<QueueStats> {
    await this.ready();
    const states = [
      "waiting",
      "prioritized",
      "delayed",
      "active",
      "completed",
      "failed",
    ] as const;
    const groups = await this.registry.list();
    const [inbox, ...perGroup] = await Promise.all([
      this.inbox.getJobCounts(...states),
      ...groups.map(({ group }) =>
        this.groupQueue({ group }).getJobCounts(...states),
      ),
    ]);
    const held = (state: (typeof states)[number]) => inbox?.[state] ?? 0;
    const delivered = (state: (typeof states)[number]) =>
      perGroup.reduce((total, counts) => total + (counts[state] ?? 0), 0);
    return {
      // An inbox job a router works on right now is still undelivered.
      pending:
        held("waiting") +
        held("prioritized") +
        held("active") +
        delivered("waiting") +
        delivered("prioritized"),
      delayed: held("delayed") + delivered("delayed"),
      processing: delivered("active"),
      completed: delivered("completed"),
      failed: held("failed") + delivered("failed"),
      consumerGroups: groups.filter((entry) => !entry.expired).length,
      scope: "cluster",
    };
  }

  async listJobs({
    state,
    offset: requestedOffset,
    limit: requestedLimit,
  }: ListJobsOptions): Promise<ListJobsResult> {
    if (this.stopped) return { items: [], total: 0, hasMore: false };
    await this.ready();
    const offset = Math.max(0, requestedOffset);
    const limit = Math.max(0, requestedLimit);
    if (state === "scheduled") return await this.listSchedules({ offset, limit });

    const groups = await this.registry.list();
    // Runs happen in the group queues; the inbox holds what no group has
    // received yet (start delays, schedules) and jobs that failed before 1.0.
    const sources: Array<{ queue: BullQueue; consumerGroup?: string }> =
      groups.map(({ group }) => ({
        queue: this.groupQueue({ group }),
        consumerGroup: group,
      }));
    if (state !== "active" && state !== "completed") {
      sources.push({ queue: this.inbox });
    }
    const finished = state === "completed" || state === "failed";

    // The next run of a schedule waits among the delayed jobs of the inbox. It
    // is not pending work: read that many more, and leave them out.
    const schedules =
      state === "pending" ? await this.inbox.getJobSchedulersCount() : 0;

    let total = 0;
    const rows: JobSummary[] = [];
    await Promise.all(
      sources.flatMap(({ queue, consumerGroup }) =>
        LIST_STATES[state].map(async ({ type, reported }) => {
          const skipped =
            queue === this.inbox && type === "delayed" ? schedules : 0;
          const held = await queue.getJobCountByTypes(type);
          const count = Math.max(0, held - skipped);
          total += count;
          if (limit === 0 || count === 0) return;
          const jobs = await queue.getJobs(
            [type],
            0,
            offset + limit + skipped - 1,
            !finished,
          );
          for (const job of jobs) {
            // Removed between the two reads.
            if (!job) continue;
            if (skipped > 0 && job.repeatJobKey !== undefined) continue;
            rows.push(this.summarize({ job, state: reported, consumerGroup }));
          }
        }),
      ),
    );

    const sortKey = (row: JobSummary): number =>
      finished
        ? -(row.finishedAt?.getTime() ?? 0)
        : ((state === "active" ? row.startedAt : row.enqueuedAt)?.getTime() ?? 0);
    const items = rows
      .toSorted((a, b) => sortKey(a) - sortKey(b))
      .slice(offset, offset + limit);
    return { items, total, hasMore: offset + items.length < total };
  }

  /** One row per recurring schedule, the next one to run first. */
  private async listSchedules({
    offset,
    limit,
  }: {
    offset: number;
    limit: number;
  }): Promise<ListJobsResult> {
    const total = await this.inbox.getJobSchedulersCount();
    if (limit === 0) return { items: [], total, hasMore: offset < total };
    const schedulers = await this.inbox.getJobSchedulers(
      offset,
      offset + limit - 1,
      true,
    );
    const items = schedulers.map(
      ({ key, next }): JobSummary => ({
        id: key,
        scheduleId: key,
        name: this.name,
        state: "scheduled",
        // The schedule is current as of now; the run lies in the future.
        enqueuedAt: new Date(),
        attempts: 0,
        recurring: true,
        ...(next === undefined ? {} : { nextRunAt: new Date(next) }),
      }),
    );
    return { items, total, hasMore: offset + items.length < total };
  }

  private summarize({
    job,
    state,
    consumerGroup,
  }: {
    job: Job<unknown>;
    state: JobState;
    consumerGroup: string | undefined;
  }): JobSummary {
    const delivery =
      consumerGroup === undefined
        ? undefined
        : deliverySchema.safeParse(job.data).data;
    const summary: JobSummary = {
      id: delivery?.id ?? job.opts.deduplication?.id ?? job.id ?? "",
      name: this.name,
      state,
      enqueuedAt: new Date(job.timestamp),
      attempts: job.attemptsMade + (state === "active" ? 1 : 0),
    };
    if (consumerGroup !== undefined) summary.consumerGroup = consumerGroup;
    const scheduleId =
      job.repeatJobKey ?? scheduleIdOf({ deliveryId: delivery?.id });
    if (scheduleId !== undefined) summary.scheduleId = scheduleId;
    if (job.processedOn !== undefined) {
      summary.startedAt = new Date(job.processedOn);
    }
    if (job.finishedOn !== undefined) {
      summary.finishedAt = new Date(job.finishedOn);
    }
    if (state === "delayed") {
      summary.nextRunAt = dueAt({ job });
      if (job.repeatJobKey !== undefined) summary.recurring = true;
    }
    if (state === "failed" && job.failedReason) {
      summary.failedReason = job.failedReason;
    }
    return summary;
  }

  // ─── Stopping ───────────────────────────────────────────────────────────

  async stop(): Promise<void> {
    this.stopping ??= this.stopAll();
    await this.stopping;
  }

  private stopConsumers(): Promise<void> {
    this.consumersStopped ??= this.stopAllConsumers();
    return this.consumersStopped;
  }

  private async stopAllConsumers(): Promise<void> {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();

    const locals = [...this.groups.values()];
    const own = locals.filter((local) => local.lifetime === "instance");
    // This process receives no more broadcasts ...
    for (const { group } of own) {
      await this.attempt({
        what: `removing consumer group '${group}'`,
        run: async () => {
          await this.redis.ensureReady();
          await this.registry.remove({ group });
        },
      });
    }
    // ... finishes what it started (a handler may still enqueue) ...
    const { router } = this;
    this.router = undefined;
    await Promise.all(
      [router, ...locals.map((local) => local.worker)].map((worker) =>
        this.attempt({
          what: "closing a worker",
          run: async () => worker?.close(),
        }),
      ),
    );
    await Promise.all(this.closing);
    this.groups.clear();
    // ... and leaves nothing of its own behind.
    for (const { group } of own) {
      await this.attempt({
        what: `discarding consumer group '${group}'`,
        run: async () => {
          await this.redis.ensureReady();
          await this.groupQueue({ group }).obliterate({ force: true });
        },
      });
    }
  }

  private async stopAll(): Promise<void> {
    await this.stopConsumers();
    this.stopped = true;
    for (const queue of [this.inboxQueue, ...this.groupQueues.values()]) {
      await this.attempt({
        what: "closing a queue",
        run: async () => queue?.close(),
      });
    }
    this.groupQueues.clear();
    await this.attempt({
      what: "stopping the housekeeping",
      run: this.onStopped,
    });
    await this.redis.release();
  }
}

/**
 * When a delayed job is due. BullMQ keeps the length of the CURRENT delay on
 * the job: the start delay counts from the enqueue, a retry from the last run.
 */
function dueAt({ job }: { job: Job<unknown> }): Date {
  return new Date((job.processedOn ?? job.timestamp) + (job.delay ?? 0));
}

/** Which BullMQ states make up a state of the queue contract. */
const LIST_STATES: Record<
  Exclude<JobState, "scheduled">,
  ReadonlyArray<{ type: JobType; reported: JobState }>
> = {
  waiting: [
    { type: "waiting", reported: "waiting" },
    { type: "prioritized", reported: "waiting" },
  ],
  delayed: [{ type: "delayed", reported: "delayed" }],
  pending: [
    { type: "waiting", reported: "waiting" },
    { type: "prioritized", reported: "waiting" },
    { type: "delayed", reported: "delayed" },
  ],
  active: [{ type: "active", reported: "active" }],
  completed: [{ type: "completed", reported: "completed" }],
  failed: [{ type: "failed", reported: "failed" }],
};
