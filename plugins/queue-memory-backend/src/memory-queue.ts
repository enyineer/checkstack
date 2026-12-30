import {
  assertConsumeOptions,
  assertEnqueueOptions,
  assertRecurringOptions,
  isUnrecoverableJobError,
  nextCronRun,
  cronTimezone,
  retryDelaySeconds,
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
  type RecurringSchedule,
  type ScheduleRecurringOptions,
} from "@checkstack/queue-api";
import { queueEnqueuedCounter, queueProcessedCounter } from "./metrics";
import type { Logger } from "@checkstack/common";
import {
  extractErrorMessage,
  type ConnectionTestOutcome,
} from "@checkstack/common";
import { InMemoryQueueConfig } from "./plugin";

/** Longest `setTimeout` (~24.8 days); a longer one fires immediately. */
const MAX_TIMEOUT = 2_147_483_647;

/** Maximum history entries kept per terminal state (completed/failed). */
const HISTORY_CAP = 200;

/** A stored job, shared by the groups that receive it. */
interface StoredJob {
  id: string;
  deduplicate: boolean;
  /**
   * JSON, like in every other backend: each group gets its own copy, and a
   * payload that does not survive serialization shows up in development.
   */
  json: string | undefined;
  priority: number;
  timestamp: Date;
  dueAt: Date;
  availableAt: Date;
  /** The schedule this is a run of. */
  recurringId?: string;
}

/** One group's copy of a job. */
interface Delivery {
  job: StoredJob;
  /** Failed attempts so far. */
  attempts: number;
  availableAt: Date;
}

interface ConsumerGroup<T> {
  name: string;
  lifetime: "shared" | "instance";
  maxRetries: number;
  consumers: QueueConsumer<T>[];
  next: number;
  /** Ready to run: highest priority first, then in order. */
  waiting: Delivery[];
  /** Waiting for a retry (or moved here before they were due). */
  delayed: Set<Delivery>;
  /**
   * The caller-chosen ids of every unfinished delivery, with the job to run
   * once more when one was enqueued while the first is running.
   */
  ids: Map<string, { running: boolean; followUp?: StoredJob }>;
}

type RecurringJob = {
  jobId: string;
  json: string | undefined;
  priority: number;
  nextRunAt: Date;
  timer?: ReturnType<typeof setTimeout>;
} & RecurringSchedule;

interface ActiveJob {
  id: string;
  scheduleId?: string;
  consumerGroup: string;
  enqueuedAt: Date;
  startedAt: Date;
  attempts: number;
}

interface FinishedJob extends ActiveJob {
  state: "completed" | "failed";
  finishedAt: Date;
  failedReason?: string;
}

function decode<T>(json: string | undefined): T {
  // Every consumer parses the data with its payload schema, see `getQueue`.
  return (json === undefined ? undefined : JSON.parse(json)) as T;
}

const dueTime = (row: JobSummary): number => row.nextRunAt?.getTime() ?? 0;

/** Insert behind every delivery of the same or a higher priority. */
function insertByPriority({
  list,
  delivery,
}: {
  list: Delivery[];
  delivery: Delivery;
}): void {
  let index = list.length;
  while (index > 0 && list[index - 1]!.job.priority < delivery.job.priority) {
    index--;
  }
  list.splice(index, 0, delivery);
}

/**
 * The in-process queue backend: one pod only, nothing survives a restart.
 *
 * It implements the same contract as the distributed backends (the shared
 * contract tests run against both), with the same two steps: a job waits in the
 * inbox until it is due and a group exists, then every group gets its own copy.
 */
export class InMemoryQueue<T> implements Queue<T> {
  /** Not due yet, or held because no group is registered. */
  private readonly inbox = new Set<StoredJob>();
  private readonly groups = new Map<string, ConsumerGroup<T>>();
  private readonly recurringJobs = new Map<string, RecurringJob>();
  private readonly active = new Set<ActiveJob>();
  /** Most recent first, at most {@link HISTORY_CAP}. */
  private readonly completed: FinishedJob[] = [];
  private readonly failed: FinishedJob[] = [];
  private readonly finishedCounts = { completed: 0, failed: 0 };
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly heartbeat: ReturnType<typeof setInterval> | undefined;
  /** Rotates, so a busy group cannot starve the others. */
  private nextGroup = 0;
  private stopped = false;

  constructor(
    private readonly name: string,
    private readonly config: InMemoryQueueConfig,
    private readonly logger: Logger,
  ) {
    // Timers do not fire while the machine sleeps: look for due jobs too.
    if (config.heartbeatIntervalMs > 0) {
      this.heartbeat = setInterval(
        () => this.advance(),
        config.heartbeatIntervalMs,
      );
    }
  }

  private toMs(seconds: number): number {
    return seconds * 1000 * this.config.delayMultiplier;
  }

  // ─── Producing ──────────────────────────────────────────────────────────

  async enqueue({
    data,
    options,
  }: {
    data: T;
    options?: EnqueueOptions;
  }): Promise<string> {
    assertEnqueueOptions(options);
    if (this.stopped) throw new Error("Queue has been stopped");
    const { jobId, priority = 0, startDelay = 0 } = options ?? {};
    if (jobId !== undefined && this.isInInbox({ id: jobId })) return jobId;
    this.makeRoom();

    const now = Date.now();
    const id = jobId ?? crypto.randomUUID();
    this.store({
      job: {
        id,
        deduplicate: jobId !== undefined,
        json: JSON.stringify(data),
        priority,
        timestamp: new Date(now),
        dueAt: new Date(now + this.toMs(startDelay)),
        availableAt: new Date(now + this.toMs(startDelay)),
      },
    });
    return id;
  }

  private isInInbox({ id }: { id: string }): boolean {
    for (const job of this.inbox) {
      if (job.deduplicate && job.id === id) return true;
    }
    return false;
  }

  /** The inbox and the longest group: what `maxQueueSize` limits. */
  private pendingSize(): number {
    return (
      this.inbox.size +
      Math.max(
        0,
        ...[...this.groups.values()].map(
          (group) => group.waiting.length + group.delayed.size,
        ),
      )
    );
  }

  /** Refuse a job when the queue is full; jobs nobody can consume go first. */
  private makeRoom(): void {
    if (this.pendingSize() < this.config.maxQueueSize) return;
    for (const group of this.groups.values()) {
      if (group.consumers.length > 0) continue;
      const dropped = group.waiting.shift();
      if (dropped) group.ids.delete(dropped.job.id);
    }
    if (this.pendingSize() >= this.config.maxQueueSize) {
      throw new Error(
        `Queue '${this.name}' is full (max: ${this.config.maxQueueSize})`,
      );
    }
  }

  private store({ job }: { job: StoredJob }): void {
    queueEnqueuedCounter().add({ value: 1, attributes: { queue: this.name } });
    this.inbox.add(job);
    this.wakeAt({ date: job.availableAt });
    this.advance();
  }

  private wakeAt({ date }: { date: Date }): void {
    const ms = date.getTime() - Date.now();
    if (ms <= 0) return;
    const timer = setTimeout(
      () => {
        this.timers.delete(timer);
        if (ms > MAX_TIMEOUT) this.wakeAt({ date });
        else this.advance();
      },
      Math.min(ms, MAX_TIMEOUT),
    );
    this.timers.add(timer);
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
    if (this.stopped) throw new Error("Queue has been stopped");
    const group = this.groupOf({
      name: options.consumerGroup,
      lifetime: options.groupLifetime ?? "shared",
      maxRetries: options.maxRetries ?? 3,
    });
    group.consumers.push(consumer);
    this.advance();

    return {
      close: async ({ deleteGroup = false } = {}) => {
        const index = group.consumers.indexOf(consumer);
        if (index !== -1) group.consumers.splice(index, 1);
        if (group.consumers.length > 0) return;
        if (
          (deleteGroup || group.lifetime === "instance") &&
          this.groups.get(group.name) === group
        ) {
          this.groups.delete(group.name);
        }
      },
    };
  }

  private groupOf({
    name,
    lifetime,
    maxRetries,
  }: Pick<ConsumerGroup<T>, "name" | "lifetime" | "maxRetries">): ConsumerGroup<T> {
    const existing = this.groups.get(name);
    if (existing) {
      existing.lifetime = lifetime;
      existing.maxRetries = maxRetries;
      return existing;
    }
    const group: ConsumerGroup<T> = {
      name,
      lifetime,
      maxRetries,
      consumers: [],
      next: 0,
      waiting: [],
      delayed: new Set(),
      ids: new Map(),
    };
    this.groups.set(name, group);
    return group;
  }

  /** Move everything that is due one step on, and start what fits. */
  private advance(): void {
    if (this.stopped) return;
    const now = Date.now();
    if (this.groups.size > 0) {
      for (const job of this.inbox) {
        if (job.availableAt.getTime() > now) continue;
        this.inbox.delete(job);
        for (const group of this.groups.values()) {
          this.addDelivery({
            group,
            delivery: { job, attempts: 0, availableAt: job.availableAt },
          });
        }
      }
    }
    for (const group of this.groups.values()) {
      for (const delivery of group.delayed) {
        if (delivery.availableAt.getTime() > now) continue;
        group.delayed.delete(delivery);
        insertByPriority({ list: group.waiting, delivery });
      }
    }
    while (this.active.size < this.config.concurrency) {
      const next = this.takeNext();
      if (!next) break;
      void this.run(next);
    }
  }

  private addDelivery({
    group,
    delivery,
  }: {
    group: ConsumerGroup<T>;
    delivery: Delivery;
  }): void {
    const { job } = delivery;
    if (job.deduplicate) {
      const existing = group.ids.get(job.id);
      if (existing) {
        if (existing.running) existing.followUp = job;
        return;
      }
      group.ids.set(job.id, { running: false });
    }
    if (delivery.availableAt.getTime() > Date.now()) {
      group.delayed.add(delivery);
      this.wakeAt({ date: delivery.availableAt });
    } else {
      insertByPriority({ list: group.waiting, delivery });
    }
  }

  private takeNext():
    | { group: ConsumerGroup<T>; consumer: QueueConsumer<T>; delivery: Delivery }
    | undefined {
    const groups = [...this.groups.values()];
    for (let step = 0; step < groups.length; step++) {
      const group = groups[(this.nextGroup + step) % groups.length]!;
      const consumer = group.consumers[group.next % group.consumers.length];
      if (!consumer || group.waiting.length === 0) continue;
      group.next++;
      this.nextGroup = (this.nextGroup + step + 1) % groups.length;
      return { group, consumer, delivery: group.waiting.shift()! };
    }
    return undefined;
  }

  private async run({
    group,
    consumer,
    delivery,
  }: {
    group: ConsumerGroup<T>;
    consumer: QueueConsumer<T>;
    delivery: Delivery;
  }): Promise<void> {
    const { job } = delivery;
    const active: ActiveJob = {
      id: job.id,
      ...(job.recurringId === undefined ? {} : { scheduleId: job.recurringId }),
      consumerGroup: group.name,
      enqueuedAt: job.timestamp,
      startedAt: new Date(),
      attempts: delivery.attempts + 1,
    };
    this.active.add(active);
    const known = job.deduplicate ? group.ids.get(job.id) : undefined;
    if (known) known.running = true;
    try {
      await consumer({
        id: job.id,
        data: decode<T>(job.json),
        priority: job.priority,
        timestamp: job.timestamp,
        dueAt: job.dueAt,
        attempts: delivery.attempts,
      });
      this.finish({ group, job, active, state: "completed" });
    } catch (error) {
      this.logger.error(
        `Job ${job.id} failed in group ${group.name} (run ${active.attempts} of ${group.maxRetries + 1}):`,
        error,
      );
      // A job that can never succeed (malformed persisted data) skips its
      // retries and goes straight to failed.
      if (isUnrecoverableJobError(error) || active.attempts > group.maxRetries) {
        this.finish({
          group,
          job,
          active,
          state: "failed",
          failedReason: extractErrorMessage(error),
        });
      } else {
        if (known) known.running = false;
        const failedAttempts = active.attempts;
        const retry: Delivery = {
          job,
          attempts: failedAttempts,
          availableAt: new Date(
            Date.now() + this.toMs(retryDelaySeconds({ failedAttempts })),
          ),
        };
        group.delayed.add(retry);
        this.wakeAt({ date: retry.availableAt });
      }
    } finally {
      this.active.delete(active);
      this.advance();
    }
  }

  private finish({
    group,
    job,
    active,
    state,
    failedReason,
  }: {
    group: ConsumerGroup<T>;
    job: StoredJob;
    active: ActiveJob;
    state: "completed" | "failed";
    failedReason?: string;
  }): void {
    if (job.deduplicate) {
      const followUp = group.ids.get(job.id)?.followUp;
      group.ids.delete(job.id);
      if (followUp) {
        this.addDelivery({
          group,
          delivery: {
            job: followUp,
            attempts: 0,
            availableAt: followUp.availableAt,
          },
        });
      }
    }
    this.finishedCounts[state]++;
    queueProcessedCounter().add({ value: 1, attributes: { queue: this.name, status: state } });
    const history = this[state];
    history.unshift({
      ...active,
      state,
      finishedAt: new Date(),
      ...(failedReason === undefined ? {} : { failedReason }),
    });
    if (history.length > HISTORY_CAP) history.length = HISTORY_CAP;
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
    if (this.stopped) throw new Error("Queue has been stopped");
    const { jobId, priority = 0, startDelay = 0 } = options;
    const json = JSON.stringify(data);

    const existing = this.recurringJobs.get(jobId);
    if (
      existing &&
      existing.intervalSeconds === options.intervalSeconds &&
      existing.cronPattern === options.cronPattern &&
      existing.timezone === cronTimezone(options)
    ) {
      existing.json = json;
      existing.priority = priority;
      return jobId;
    }
    if (existing) this.dropRecurring({ job: existing });

    const schedule: RecurringSchedule =
      options.cronPattern === undefined
        ? { intervalSeconds: options.intervalSeconds }
        : {
            cronPattern: options.cronPattern,
            timezone: cronTimezone(options),
          };
    const job: RecurringJob = {
      jobId,
      json,
      priority,
      nextRunAt:
        options.cronPattern === undefined
          ? new Date(Date.now() + this.toMs(startDelay))
          : nextCronRun({
              cronPattern: options.cronPattern,
              timezone: cronTimezone(options),
            }),
      ...schedule,
    };
    this.recurringJobs.set(jobId, job);
    this.armRecurring({ job });
    return jobId;
  }

  private armRecurring({ job }: { job: RecurringJob }): void {
    const ms = job.nextRunAt.getTime() - Date.now();
    if (ms <= 0) {
      this.fireRecurring({ job });
      return;
    }
    job.timer = setTimeout(
      () => this.armRecurring({ job }),
      Math.min(ms, MAX_TIMEOUT),
    );
  }

  private fireRecurring({ job }: { job: RecurringJob }): void {
    if (this.stopped || this.recurringJobs.get(job.jobId) !== job) return;
    const dueAt = job.nextRunAt;
    if (job.cronPattern === undefined) {
      // Stay on the grid of the first run; runs missed while the machine slept
      // are not made up for.
      const intervalMs = Math.max(1, this.toMs(job.intervalSeconds));
      const missed = Math.floor((Date.now() - dueAt.getTime()) / intervalMs);
      job.nextRunAt = new Date(dueAt.getTime() + (missed + 1) * intervalMs);
    } else {
      job.nextRunAt = nextCronRun({
        cronPattern: job.cronPattern,
        timezone: job.timezone,
      });
    }
    job.timer = setTimeout(
      () => this.armRecurring({ job }),
      Math.min(job.nextRunAt.getTime() - Date.now(), MAX_TIMEOUT),
    );
    try {
      this.makeRoom();
    } catch (error) {
      this.logger.error(`Skipped a run of '${job.jobId}':`, error);
      return;
    }
    this.store({
      job: {
        id: `${job.jobId}:${dueAt.getTime()}`,
        deduplicate: false,
        json: job.json,
        priority: job.priority,
        timestamp: dueAt,
        dueAt,
        availableAt: dueAt,
        recurringId: job.jobId,
      },
    });
  }

  /** Forget a schedule and its runs that have not started. */
  private dropRecurring({ job }: { job: RecurringJob }): void {
    if (job.timer) clearTimeout(job.timer);
    this.recurringJobs.delete(job.jobId);
    for (const stored of this.inbox) {
      if (stored.recurringId === job.jobId) this.inbox.delete(stored);
    }
    for (const group of this.groups.values()) {
      group.waiting = group.waiting.filter(
        (delivery) => delivery.job.recurringId !== job.jobId,
      );
    }
  }

  async cancelRecurring({ jobId }: { jobId: string }): Promise<void> {
    const job = this.recurringJobs.get(jobId);
    if (job) this.dropRecurring({ job });
  }

  async listRecurringJobs(): Promise<string[]> {
    return [...this.recurringJobs.keys()];
  }

  async getRecurringJobDetails({
    jobId,
  }: {
    jobId: string;
  }): Promise<RecurringJobDetails<T> | undefined> {
    const job = this.recurringJobs.get(jobId);
    if (!job) return undefined;
    const details = {
      jobId,
      data: decode<T>(job.json),
      priority: job.priority,
      nextRunAt: job.nextRunAt,
    };
    return job.cronPattern === undefined
      ? { ...details, intervalSeconds: job.intervalSeconds }
      : {
          ...details,
          cronPattern: job.cronPattern,
          timezone: job.timezone,
        };
  }

  // ─── Switching to another backend ───────────────────────────────────────

  async movePending({
    receive,
  }: {
    receive: (job: PendingJob<T>) => Promise<void>;
  }): Promise<number> {
    await this.stop();
    let moved = 0;
    const hand = async ({
      job,
      attempts,
      availableAt,
      consumerGroup,
    }: Delivery & { consumerGroup?: string }) => {
      await receive({
        id: job.id,
        deduplicate: job.deduplicate,
        data: decode<T>(job.json),
        priority: job.priority,
        timestamp: job.timestamp,
        dueAt: job.dueAt,
        attempts,
        ...(availableAt.getTime() > Date.now() ? { availableAt } : {}),
        ...(consumerGroup === undefined ? {} : { consumerGroup }),
      });
      moved++;
    };
    for (const job of this.inbox) {
      await hand({ job, attempts: 0, availableAt: job.availableAt });
      this.inbox.delete(job);
    }
    for (const group of this.groups.values()) {
      if (group.lifetime === "instance") continue;
      for (const delivery of [...group.waiting, ...group.delayed]) {
        await hand({ ...delivery, consumerGroup: group.name });
        group.delayed.delete(delivery);
        group.waiting = group.waiting.filter((other) => other !== delivery);
      }
    }
    return moved;
  }

  async importPending({ job }: { job: PendingJob<T> }): Promise<void> {
    if (this.stopped) throw new Error("Queue has been stopped");
    const availableAt = job.availableAt ?? new Date();
    const stored: StoredJob = {
      id: job.id,
      deduplicate: job.deduplicate,
      json: JSON.stringify(job.data),
      priority: job.priority,
      timestamp: job.timestamp,
      dueAt: job.dueAt,
      availableAt,
    };
    if (job.consumerGroup === undefined) {
      if (job.deduplicate && this.isInInbox({ id: job.id })) return;
      this.store({ job: stored });
      return;
    }
    const group =
      this.groups.get(job.consumerGroup) ??
      this.groupOf({
        name: job.consumerGroup,
        lifetime: "shared",
        maxRetries: 3,
      });
    this.addDelivery({
      group,
      delivery: { job: stored, attempts: job.attempts, availableAt },
    });
    this.advance();
  }

  // ─── Statistics ─────────────────────────────────────────────────────────

  async getInFlightCount(): Promise<number> {
    return this.active.size;
  }

  async getStats(): Promise<QueueStats> {
    const now = Date.now();
    let pending = 0;
    let delayed = this.recurringJobs.size;
    for (const job of this.inbox) {
      if (job.availableAt.getTime() > now) delayed++;
      else pending++;
    }
    for (const group of this.groups.values()) {
      pending += group.waiting.length;
      delayed += group.delayed.size;
    }
    return {
      pending,
      delayed,
      processing: this.active.size,
      ...this.finishedCounts,
      consumerGroups: this.groups.size,
      scope: "instance",
    };
  }

  /** Jobs that have not started, plus one row per recurring schedule. */
  private notStarted(): JobSummary[] {
    const now = Date.now();
    const rows: JobSummary[] = [];
    const add = ({
      job,
      attempts,
      availableAt,
      consumerGroup,
    }: Delivery & { consumerGroup?: string }) => {
      const isDelayed = availableAt.getTime() > now;
      rows.push({
        id: job.id,
        name: this.name,
        state: isDelayed ? "delayed" : "waiting",
        enqueuedAt: job.timestamp,
        attempts,
        ...(job.recurringId === undefined ? {} : { scheduleId: job.recurringId }),
        ...(consumerGroup === undefined ? {} : { consumerGroup }),
        ...(isDelayed ? { nextRunAt: availableAt } : {}),
      });
    };
    for (const job of this.inbox) {
      add({ job, attempts: 0, availableAt: job.availableAt });
    }
    for (const group of this.groups.values()) {
      for (const delivery of [...group.waiting, ...group.delayed]) {
        add({ ...delivery, consumerGroup: group.name });
      }
    }
    rows.sort((a, b) => a.enqueuedAt.getTime() - b.enqueuedAt.getTime());
    for (const job of this.recurringJobs.values()) {
      rows.push({
        id: job.jobId,
        scheduleId: job.jobId,
        name: this.name,
        state: "delayed",
        // The schedule is current as of now; the run lies in the future.
        enqueuedAt: new Date(),
        attempts: 0,
        nextRunAt: job.nextRunAt,
        recurring: true,
      });
    }
    return rows;
  }

  async listJobs({
    state,
    offset: requestedOffset,
    limit: requestedLimit,
  }: ListJobsOptions): Promise<ListJobsResult> {
    const offset = Math.max(0, requestedOffset);
    const limit = Math.max(0, requestedLimit);
    const rows = this.rowsIn({ state });
    const items = rows.slice(offset, offset + limit);
    return {
      items,
      total: rows.length,
      hasMore: offset + items.length < rows.length,
    };
  }

  private rowsIn({ state }: { state: JobState }): JobSummary[] {
    if (state === "completed" || state === "failed") {
      return this[state].map((job) => ({ ...job, name: this.name }));
    }
    if (state === "active") {
      return [...this.active]
        .toSorted((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
        .map((job) => ({ ...job, name: this.name, state: "active" as const }));
    }
    const rows = this.notStarted();
    if (state === "scheduled") {
      return rows
        .filter((row) => row.recurring)
        .map((row) => ({ ...row, state }))
        .toSorted((a, b) => dueTime(a) - dueTime(b));
    }
    return rows.filter((row) =>
      state === "pending" ? !row.recurring : row.state === state,
    );
  }

  async testConnection(): Promise<ConnectionTestOutcome> {
    // The in-memory queue lives in this process: always available.
    return { ok: true, message: "The in-memory queue is ready." };
  }

  /** Jobs that have not started stay readable for {@link movePending}. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const job of this.recurringJobs.values()) {
      if (job.timer) clearTimeout(job.timer);
    }
    while (this.active.size > 0) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}
