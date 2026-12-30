import type { ConnectionTestOutcome } from "@checkstack/common";

export interface QueueJob<T = unknown> {
  /**
   * The id `enqueue` returned (the caller's `jobId` when it passed one). For a
   * run of a recurring schedule it is an id of that one run.
   */
  id: string;
  data: T;
  /** {@link EnqueueOptions.priority}; higher runs first. */
  priority?: number;
  /** When the job was enqueued; for a recurring run, when it was due. */
  timestamp: Date;
  /**
   * When the job could first run: when it was enqueued, or later by its start
   * delay. Retries do not change it. A job that waited long (nothing consumed
   * the queue) is recognized by it.
   */
  dueAt: Date;
  /**
   * How many earlier attempts of this consumer group failed: 0 on the first
   * run, 1 on the first retry.
   */
  attempts?: number;
}

/**
 * Schedule configuration: either interval-based or cron-based
 */
export type RecurringSchedule =
  | { intervalSeconds: number; cronPattern?: never; timezone?: never }
  | {
      cronPattern: string;
      intervalSeconds?: never;
      /** IANA time zone the pattern is read in. {@link DEFAULT_CRON_TIMEZONE} when left out. */
      timezone?: string;
    };

/** Cron patterns are read in UTC unless the schedule names another zone. */
export const DEFAULT_CRON_TIMEZONE = "UTC";

/**
 * Details of a recurring job for migration purposes
 */
export type RecurringJobDetails<T = unknown> = {
  jobId: string;
  data: T;
  priority?: number;
  nextRunAt?: Date;
} & RecurringSchedule;

/**
 * A job that has not started, on its way from one queue backend to another when
 * an administrator switches the backend.
 */
export interface PendingJob<T = unknown> {
  /** The public job id. */
  id: string;
  /** The id is the caller's `jobId`, so the job keeps deduplicating by it. */
  deduplicate: boolean;
  data: T;
  priority: number;
  timestamp: Date;
  /** {@link QueueJob.dueAt}, unchanged by the move. */
  dueAt: Date;
  /** When the job is due; absent when it can run now. */
  availableAt?: Date;
  /** Failed attempts so far. */
  attempts: number;
  /** Set when only this group still has to run the job; absent for all groups. */
  consumerGroup?: string;
}

/** Processes one job. Throwing makes the backend retry it for this group. */
export interface QueueConsumer<T = unknown> {
  (job: QueueJob<T>): Promise<void>;
}

export interface ConsumeOptions {
  /**
   * The consumer group. EVERY group receives a copy of every job; within one
   * group a job goes to exactly one consumer, wherever in the cluster it runs.
   *
   * - The same group on every pod = a work queue: one pod does the work.
   * - A group per pod (with `groupLifetime: "instance"`) = a broadcast: every
   *   pod gets the job.
   *
   * The name is persisted by a distributed backend. Renaming a group strands
   * the jobs waiting for the old name.
   */
  consumerGroup: string;

  /**
   * How long the group outlives its consumers.
   *
   * - `"shared"` (default): the group is a durable registration. Jobs enqueued
   *   while no pod is consuming wait for it, across restarts.
   * - `"instance"`: the group belongs to this process. It ends when the queue
   *   stops, and expires on its own when the process dies, so nothing piles up
   *   for a pod that is gone. Needs a group name unique to the process.
   *
   * @default "shared"
   */
  groupLifetime?: "shared" | "instance";

  /**
   * How often a failed job is run again for this group (so `3` means up to
   * four runs), waiting 2, 4, 8, ... seconds in between. An
   * `UnrecoverableJobError` skips the retries.
   * @default 3
   */
  maxRetries?: number;
}

/** What {@link Queue.consume} resolves to: the handle of one consumer. */
export interface QueueSubscription {
  /**
   * Stop handing jobs to this consumer. Resolves without waiting for a handler
   * that is still running, so a handler may close its own subscription.
   *
   * The group stays registered when it is `"shared"`: other pods keep consuming
   * it, and jobs wait for it when there are none. Pass `deleteGroup: true` when
   * nobody will consume the group again (the plugin was uninstalled): the
   * registration and the jobs waiting for it are discarded, cluster-wide.
   */
  close(args?: { deleteGroup?: boolean }): Promise<void>;
}

/**
 * Options of {@link Queue.enqueue}.
 */
export interface EnqueueOptions {
  /**
   * An integer from 0 to 1000 ({@link QUEUE_MAX_PRIORITY}). Among the jobs that
   * are ready, higher runs first; equal priorities run in enqueue order.
   * @default 0
   */
  priority?: number;
  /** Seconds before the job becomes available for processing. */
  startDelay?: number;
  /**
   * Deduplication id, any non-empty string. `enqueue` returns it.
   *
   * - While a job with this id is delayed, waiting or waiting for a retry, a
   *   second enqueue is ignored: the job has yet to run.
   * - While it is RUNNING, the second enqueue runs once more when the job is
   *   done, because the running handler may already have read the old state.
   *   However many arrive, one follow-up runs, with the data of one of them:
   *   put ids into `data` and read the current state in the handler.
   * - Once it finished (or failed for good) the id is free.
   *
   * Each consumer group deduplicates on its own. The id merges enqueues; it does
   * not make a handler run only once ever.
   */
  jobId?: string;
}

/**
 * Options of {@link Queue.scheduleRecurring}: the schedule (interval OR cron)
 * plus the job identity.
 */
export type ScheduleRecurringOptions = {
  /**
   * Unique job ID for deduplication and updates.
   * Calling scheduleRecurring with the same jobId updates the existing job.
   */
  jobId: string;
  /**
   * Seconds before the first run of a NEW interval schedule. Ignored for a cron
   * pattern, which carries its own times, and for a schedule that already runs
   * with the same interval.
   */
  startDelay?: number;
  /** See {@link EnqueueOptions.priority}. */
  priority?: number;
} & RecurringSchedule;

/**
 * A named queue. The delivery guarantees every backend must give (and that
 * `describeQueueContract` in `@checkstack/test-utils-backend` checks):
 *
 * - AT LEAST ONCE: a group can see a job twice (its pod died while the handler
 *   ran, or a handler failed after doing part of its work and is retried).
 *   Handlers must be idempotent.
 * - Every consumer group gets every job that is enqueued after the group
 *   registered. A delayed job goes to the groups that exist when it becomes
 *   due.
 * - A job enqueued while the queue has no group at all is held and handed to
 *   the first group that registers.
 */
export interface Queue<T = unknown> {
  /**
   * Enqueue a job for processing. Resolves to the job id once the job is
   * stored: it then reaches every consumer group, or none if this rejects.
   *
   * `data` is stored as JSON, whatever the backend: consumers get a string for
   * a `Date` and nothing for `undefined`, so a payload schema that needs a date
   * uses `z.coerce.date()`.
   */
  enqueue(args: { data: T; options?: EnqueueOptions }): Promise<string>;

  /**
   * Register a consumer to process jobs.
   * `options.consumerGroup` is required: it decides whether consumers compete
   * (same group) or each receive a copy (distinct groups). A second consumer
   * of the same group shares the group's jobs with the first.
   */
  consume(args: {
    consumer: QueueConsumer<T>;
    options: ConsumeOptions;
  }): Promise<QueueSubscription>;

  /**
   * Schedule a recurring job that executes at regular intervals or on a cron schedule.
   *
   * Accepts EITHER `intervalSeconds` (fixed interval) OR `cronPattern` (cron
   * expression, read in `timezone`, UTC by default). Each run is
   * one job: every consumer group gets it once, however many pods scheduled it.
   *
   * A new interval schedule runs immediately (or after `startDelay`) and then
   * every interval; a cron schedule runs at the next matching time.
   *
   * Calling this with the id of an existing schedule UPDATES it, and must be
   * safe to repeat (every pod does it at boot):
   * - Same interval, or same pattern and time zone: `data` and `priority` change, the next run
   *   keeps its time. No extra run happens.
   * - Anything else: the old next run is dropped and the new
   *   schedule starts like a new one.
   *
   * Resolves to the job id; rejects a cron pattern that does not parse.
   */
  scheduleRecurring(args: {
    data: T;
    options: ScheduleRecurringOptions;
  }): Promise<string>;

  /**
   * Cancel a recurring job. A no-op when it does not exist. A run that was
   * already handed to a consumer group can still execute.
   */
  cancelRecurring(args: { jobId: string }): Promise<void>;

  /**
   * List all recurring job IDs
   * Used for reconciliation to detect orphaned jobs
   * @returns Array of job IDs for all recurring jobs
   */
  listRecurringJobs(): Promise<string[]>;

  /**
   * Get details of a recurring job for migration purposes.
   * Resolves to `undefined` when the job does not exist.
   */
  getRecurringJobDetails(args: {
    jobId: string;
  }): Promise<RecurringJobDetails<T> | undefined>;

  /**
   * Names the data this queue works on: the same for every process and after a
   * restart, and another one once the data is gone and the storage starts
   * empty. The platform asks from time to time and creates the recurring
   * schedules again when it changed, so implement it when the storage can be
   * lost while the platform keeps running (Redis). Leave it out when the data
   * lives and ends with the process.
   */
  storageId?(): Promise<string>;

  /**
   * Hand every job that has not started to `receive`, and remove it here once
   * `receive` resolved. Stops this process's consumers first (waiting for the
   * running handlers); the caller calls {@link stop} afterwards. Recurring
   * schedules and the jobs of `"instance"` groups are not included.
   *
   * The platform calls this when another backend takes over, on every pod, so
   * two pods must be able to run it at the same time without either of them
   * missing a job or handing one out twice. Resolves to the number of jobs.
   */
  movePending(args: {
    receive: (job: PendingJob<T>) => Promise<void>;
  }): Promise<number>;

  /** Store a job another backend handed over by {@link movePending}. */
  importPending(args: { job: PendingJob<T> }): Promise<void>;

  /**
   * Get the number of jobs currently being processed
   * Used to warn users before switching backends
   */
  getInFlightCount(): Promise<number>;

  /**
   * Test the connection to the queue backend. Answers with an outcome:
   * `ok: false` means the check completed and the backend is not usable
   * (unreachable, credentials rejected); a thrown error is also reported as a
   * failed outcome by `runConnectionTest`.
   */
  testConnection(): Promise<ConnectionTestOutcome>;

  /**
   * Stop consuming: waits for running handlers, ends this process's
   * `"instance"` groups and releases every resource. Jobs of `"shared"` groups
   * stay stored for the other pods and the next start (as far as the backend is
   * `persistent`).
   */
  stop(): Promise<void>;

  /**
   * Get queue statistics
   */
  getStats(): Promise<QueueStats>;

  /**
   * List jobs in a particular state for the Infrastructure runtime panel,
   * paginated.
   *
   * Implementations MUST:
   * - Return summaries only (no payloads).
   * - Honor `opts.offset` and `opts.limit`.
   * - For `completed` / `failed`: return the most recent first.
   * - For `active` / `waiting` / `delayed`: return the oldest first
   *   (FIFO order — what users typically want to see).
   * - Set `total` to a cheap exact count when possible, or `null` when not.
   * - Set `hasMore` correctly so the UI can disable the "next" control.
   *
   * Backends without affordable history (e.g. fire-and-forget transports)
   * may return `{ items: [], total: 0, hasMore: false }` for terminal states.
   */
  listJobs(opts: ListJobsOptions): Promise<ListJobsResult>;
}

export interface QueueStats {
  /**
   * Deliveries that could run now but have not started: THE lag signal. Counted
   * per consumer group (one job waiting for two groups is 2), like
   * `processing`, `completed` and `failed`. Excludes `delayed`.
   */
  pending: number;
  /**
   * Deliveries that are not due yet: a start delay, the wait before a retry,
   * or the next run of a recurring schedule. Not lag.
   */
  delayed: number;
  processing: number;
  /** Finished deliveries the backend still remembers. */
  completed: number;
  /** Deliveries that failed for good and that the backend still remembers. */
  failed: number;
  /**
   * Number of registered consumer groups
   */
  consumerGroups: number;
  /**
   * Whether these stats reflect the local process only (`"instance"`) or
   * the entire deployment cluster (`"cluster"`). Backends that share state
   * across replicas (e.g. BullMQ on Redis) report `"cluster"`. Backends
   * that hold state in-process (e.g. the in-memory queue) report
   * `"instance"`; in horizontally scaled deployments, each replica returns
   * its own numbers.
   */
  scope: "instance" | "cluster";
}

/**
 * What to list. The states of a job mirror BullMQ, with two additions:
 * - `"scheduled"`: the recurring schedules, one row each.
 * - `"pending"`: one-off jobs that have not started, `"waiting"` and
 *   `"delayed"` together. A schedule always has a next run, so it would never
 *   leave this list; it has its own.
 *
 * `"delayed"` holds both the delayed one-off jobs and the next run of every
 * schedule, like `QueueStats.delayed`.
 */
export type JobState =
  | "scheduled"
  | "pending"
  | "waiting"
  | "active"
  | "delayed"
  | "completed"
  | "failed";

/**
 * Inspection summary for a single job. Carries no payload — payloads can
 * contain secrets, so they're surfaced (if at all) behind a separate
 * manage-access RPC. The Infrastructure runtime panel uses these summaries
 * for the Active / Failed / Completed sub-tables.
 */
export interface JobSummary {
  id: string;
  /** Optional job/queue name for display. */
  name?: string;
  /**
   * The consumer group this row is about: a job has one row per group it was
   * delivered to. Absent while the job is not assigned to a group yet (a start
   * delay, a recurring schedule).
   */
  consumerGroup?: string;
  /** The recurring-job key of the schedule this is a run of. */
  scheduleId?: string;
  state: JobState;
  /** Time the job was first enqueued. */
  enqueuedAt: Date;
  /** Time the job started processing, if applicable. */
  startedAt?: Date;
  /** Time the job finished (completed or failed), if applicable. */
  finishedAt?: Date;
  /** Attempts made so far (1-based on completion, 0 before first run). */
  attempts: number;
  /** Failure message, only set when `state === "failed"`. */
  failedReason?: string;
  /**
   * For recurring schedules and delayed jobs: the absolute time of the
   * next planned execution. Lets the UI render a "Next run" column for
   * scheduled/delayed rows so scheduled work is visible between runs.
   */
  nextRunAt?: Date;
  /**
   * Whether this row represents a recurring schedule (cron / interval)
   * rather than a one-shot enqueue. Used by the UI to label such rows
   * distinctly so operators can tell scheduled work from ad-hoc work.
   */
  recurring?: boolean;
}

/**
 * Options for {@link Queue.listJobs}. Offset-based pagination — backends
 * that natively use cursors (BullMQ, Redis SCAN, etc.) translate internally.
 */
export interface ListJobsOptions {
  state: JobState;
  /** Zero-based offset into the result set. */
  offset: number;
  /** Maximum summaries to return. Implementations should cap at a reasonable upper bound. */
  limit: number;
}

/**
 * Paginated result for {@link Queue.listJobs}.
 */
export interface ListJobsResult {
  items: JobSummary[];
  /** Total job count for the requested state, or `null` if the backend can't compute it cheaply. */
  total: number | null;
  /** Whether more items exist past `offset + items.length`. */
  hasMore: boolean;
}
