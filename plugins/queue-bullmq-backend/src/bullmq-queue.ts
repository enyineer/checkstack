import {
  Queue,
  QueueJob,
  QueueConsumer,
  QueueStats,
  ConsumeOptions,
  RecurringJobDetails,
  EnqueueOptions,
  ScheduleRecurringOptions,
  JobSummary,
  JobState,
  ListJobsOptions,
  ListJobsResult,
  isUnrecoverableJobError,
} from "@checkstack/queue-api";
import {
  Queue as BullQueue,
  UnrecoverableError,
  Worker,
  JobsOptions,
  JobType as BullJobType,
} from "bullmq";
import type { BullMQConfig } from "./plugin";
import {
  extractErrorMessage,
  type ConnectionTestOutcome,
} from "@checkstack/common";

/**
 * Consumer group state tracking
 */
interface ConsumerGroupState {
  worker: Worker;
  consumerCount: number;
}

/**
 * BullMQ-based queue implementation
 */
export class BullMQQueue<T = unknown> implements Queue<T> {
  private queue: BullQueue;
  private consumerGroups = new Map<string, ConsumerGroupState>();
  private stopped = false;

  constructor(
    private name: string,
    private config: BullMQConfig,
  ) {
    // Initialize BullMQ Queue with Redis connection
    this.queue = new BullQueue(name, {
      connection: {
        host: config.host,
        port: config.port,
        password: config.password,
        db: config.db,
        // Disable automatic reconnection and retries for immediate failure
         
        retryStrategy: () => null, // Don't retry, fail immediately
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        connectTimeout: 5000, // 5 second connection timeout
      },
      prefix: config.keyPrefix,
    });
  }

  /**
   * Test the Redis connection by attempting a simple operation. A Redis that
   * cannot be reached is a failed outcome (the check completed), not an error.
   */
  async testConnection(): Promise<ConnectionTestOutcome> {
    try {
      // Try to get job counts - this will fail if Redis is not accessible
      await this.queue.getJobCounts();
      return {
        ok: true,
        message: `Connected to Redis at ${this.config.host}:${this.config.port}.`,
      };
    } catch (error) {
      return {
        ok: false,
        message: `Cannot reach Redis at ${this.config.host}:${this.config.port}.`,
        details: extractErrorMessage(error),
      };
    }
  }

  async enqueue({
    data,
    options,
  }: {
    data: T;
    options?: EnqueueOptions;
  }): Promise<string> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    const jobOptions: JobsOptions = {};

    if (options?.priority !== undefined) {
      jobOptions.priority = options.priority;
    }

    if (options?.startDelay !== undefined) {
      // Convert seconds to milliseconds
      jobOptions.delay = options.startDelay * 1000;
    }

    if (options?.jobId) {
      jobOptions.jobId = options.jobId;
    }

    const job = await this.queue.add(this.name, data, jobOptions);
    return job.id!;
  }

  async consume({
    consumer,
    options,
  }: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<void> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    const { consumerGroup, maxRetries = 3 } = options;

    // Check if worker already exists for this consumer group
    let groupState = this.consumerGroups.get(consumerGroup);

    if (groupState) {
      // Increment consumer count for existing group
      groupState.consumerCount++;
    } else {
      // Create new worker for this consumer group
      const worker = new Worker(
        this.name,
        async (job) => {
          const queueJob: QueueJob<T> = {
            id: job.id!,
            // Redis hands back untyped JSON. The consumer registered through
            // `env.registerWorker` / the event bus parses it with the
            // payload schema before any handler sees it.
            data: job.data as T,
            priority: job.opts.priority,
            timestamp: new Date(job.timestamp),
            attempts: job.attemptsMade,
          };

          try {
            await consumer(queueJob);
          } catch (error) {
            // A job that can never succeed (malformed persisted data) goes
            // straight to `failed`: BullMQ skips the remaining attempts.
            if (isUnrecoverableJobError(error)) {
              throw new UnrecoverableError(error.message);
            }
            throw error;
          }
        },
        {
          connection: {
            host: this.config.host,
            port: this.config.port,
            password: this.config.password,
            db: this.config.db,
          },
          prefix: this.config.keyPrefix,
          concurrency: this.config.concurrency,
          // Durability tuning (reactive-automation-engine plan §15.4): make
          // BullMQ's defaults explicit and intentional. Stage-2 dispatch jobs
          // are short (one run); any delay/wait_until suspends and releases the
          // job rather than blocking, so the suspend-on-wait invariant
          // guarantees no job blocks longer than lockDuration. BullMQ
          // automatically renews the lock at lockDuration/2 while the processor
          // promise is pending, so no manual extendLock is needed. A worker that
          // dies mid-job has its lock expire after lockDuration; the stalled
          // check (stalledInterval) then redelivers it once (maxStalledCount).
          lockDuration: 30_000,
          stalledInterval: 30_000,
          maxStalledCount: 1,
          // BullMQ's built-in retry mechanism
          settings: {
            backoffStrategy: (attemptsMade: number) => {
              // Exponential backoff: 2^attemptsMade * 1000ms
              return Math.pow(2, attemptsMade) * 1000;
            },
          },
        },
      );

      // Configure retries at job level via job options
      worker.on("failed", async (job, err) => {
        if (job && job.attemptsMade >= maxRetries) {
          // Max retries exhausted
          console.debug(
            `Job ${job.id} exhausted retries (${job.attemptsMade}/${maxRetries}):`,
            err,
          );
        }
      });

      groupState = {
        worker,
        consumerCount: 1,
      };
      this.consumerGroups.set(consumerGroup, groupState);
    }
  }

  async scheduleRecurring({
    data,
    options,
  }: {
    data: T;
    options: ScheduleRecurringOptions;
  }): Promise<string> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    const { jobId, priority, startDelay } = options;
    const isCron = "cronPattern" in options && options.cronPattern;

    // Use upsertJobScheduler for create-or-update semantics.
    // BullMQ supports either 'every' (interval) or 'pattern' (cron).
    //
    // Honor `startDelay` on the interval path by pinning the FIRST fire to
    // `now + startDelay` via `startDate`. BullMQ's `every` scheduler captures
    // the grid PHASE from the first fire and anchors every subsequent run to it
    // (nextMillis = prevMillis + every), so a `startDate` shifts the whole
    // schedule. Without it, the phase is captured from whenever `upsert` first
    // runs - so a bootstrap loop scheduling many equal-interval jobs at ~the
    // same instant hands them all the same phase (a thundering herd). A jittered
    // `startDelay` (the health-check scheduler supplies one) therefore de-clusters
    // them, matching the in-memory backend and the queue contract. Cron schedules
    // carry their own absolute times, so startDelay does not apply there.
    await this.queue.upsertJobScheduler(
      jobId,
      isCron
        ? { pattern: options.cronPattern }
        : {
            every: options.intervalSeconds! * 1000,
            ...(startDelay && startDelay > 0
              ? { startDate: Date.now() + startDelay * 1000 }
              : {}),
          },
      {
        name: this.name,
        data,
        opts: {
          priority,
        },
      },
    );

    return jobId;
  }

  async cancelRecurring({ jobId }: { jobId: string }): Promise<void> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    await this.queue.removeJobScheduler(jobId);
  }

  async listRecurringJobs(): Promise<string[]> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    const schedulers = await this.queue.getJobSchedulers();
    return schedulers.map((scheduler) => scheduler.key);
  }

  async getRecurringJobDetails({
    jobId,
  }: {
    jobId: string;
  }): Promise<RecurringJobDetails<T> | undefined> {
    if (this.stopped) {
      throw new Error("Queue has been stopped");
    }

    const schedulers = await this.queue.getJobSchedulers();
    const scheduler = schedulers.find((s) => s.key === jobId);

    if (!scheduler) {
      return undefined;
    }

    // BullMQ scheduler template contains the data
    // Determine if it's cron-based or interval-based
    const baseDetails = {
      jobId,
      data: scheduler.template?.data as T,
      priority: scheduler.template?.opts?.priority,
      nextRunAt: scheduler.next ? new Date(scheduler.next) : undefined,
    };

    if (scheduler.pattern) {
      return { ...baseDetails, cronPattern: scheduler.pattern };
    }
    return {
      ...baseDetails,
      intervalSeconds: scheduler.every ? scheduler.every / 1000 : 0,
    };
  }

  async getInFlightCount(): Promise<number> {
    const counts = await this.queue.getJobCounts("active");
    return counts.active || 0;
  }

  async stop(): Promise<void> {
    if (this.stopped) {
      return;
    }

    this.stopped = true;

    // Close all workers gracefully
    const closePromises: Promise<void>[] = [];
    for (const groupState of this.consumerGroups.values()) {
      closePromises.push(groupState.worker.close());
    }
    await Promise.all(closePromises);

    // Close queue connection
    await this.queue.close();

    this.consumerGroups.clear();
  }

  async getStats(): Promise<QueueStats> {
    const counts = await this.queue.getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed",
    );

    return {
      pending: counts.waiting || 0,
      processing: counts.active || 0,
      completed: counts.completed || 0,
      failed: counts.failed || 0,
      consumerGroups: this.consumerGroups.size,
      scope: "cluster",
    };
  }

  async listJobs(opts: ListJobsOptions): Promise<ListJobsResult> {
    if (this.stopped) {
      return { items: [], total: 0, hasMore: false };
    }
    const limit = Math.max(0, opts.limit);
    const offset = Math.max(0, opts.offset);

    // "pending" is a virtual state covering waiting + delayed.
    const queryStates: BullJobType[] =
      opts.state === "pending"
        ? ["waiting", "delayed"]
        : [opts.state as BullJobType];

    if (limit === 0) {
      const counts = await this.queue.getJobCounts(...queryStates);
      const total = queryStates.reduce(
        (sum, s) => sum + (counts[s] ?? 0),
        0,
      );
      return { items: [], total, hasMore: total > offset };
    }

    // BullMQ getJobs accepts a state array and an inclusive [start, end] range.
    const [jobs, counts] = await Promise.all([
      this.queue.getJobs(queryStates, offset, offset + limit - 1),
      this.queue.getJobCounts(...queryStates),
    ]);
    let total: number | null = 0;
    for (const s of queryStates) {
      const c = counts[s];
      if (c === undefined) {
        total = null;
        break;
      }
      total += c;
    }

    const items: JobSummary[] = jobs.map((job) => {
      const finishedAt =
        job.finishedOn === undefined ? undefined : new Date(job.finishedOn);
      const startedAt =
        job.processedOn === undefined ? undefined : new Date(job.processedOn);
      const isDelayed =
        job.opts.delay !== undefined &&
        job.opts.delay > 0 &&
        job.processedOn === undefined;
      // For "pending" requests, classify per-job as waiting vs delayed.
      const reportedState: JobState =
        opts.state === "pending"
          ? isDelayed
            ? "delayed"
            : "waiting"
          : (opts.state as JobState);
      // BullMQ schedulers (cron / interval) materialise the next fire as a
      // delayed job; surface its trigger time so the UI can show "Next run".
      const nextRunAt =
        isDelayed && job.opts.delay !== undefined
          ? new Date(job.timestamp + job.opts.delay)
          : undefined;
      // BullMQ records `repeatJobKey` on jobs created by a scheduler.
      const recurring =
        (job.opts as { repeatJobKey?: string }).repeatJobKey !== undefined;
      const summary: JobSummary = {
        id: job.id ?? "",
        name: job.name,
        state: reportedState,
        enqueuedAt: new Date(job.timestamp),
        startedAt,
        finishedAt,
        attempts: job.attemptsMade,
      };
      if (nextRunAt) summary.nextRunAt = nextRunAt;
      if (recurring) summary.recurring = true;
      if (opts.state === "failed" && job.failedReason) {
        summary.failedReason = job.failedReason;
      }
      return summary;
    });

    const hasMore =
      total === null
        ? items.length === limit
        : offset + items.length < total;

    return { items, total, hasMore };
  }
}
