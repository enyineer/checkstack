import type { Queue, QueueJob } from "@checkstack/queue-api";
import type { Logger } from "./types";

/**
 * Persisted names of a job or worker.
 *
 * Queue names, consumer groups and recurring-job keys live in the queue
 * backend (Redis) and are shared by every pod: renaming one leaves the old
 * schedule running next to the new one. The framework therefore derives them
 * from the plugin id and the job `id` by ONE convention, and a job that
 * predates the convention pins the exact strings it has always used here.
 * Pinned names are permanent: never edit them without a migration that
 * cancels the old schedule.
 */
export interface JobNames {
  /** Queue name. Default: `<pluginId>-<id>`. */
  queue?: string;
  /** Consumer group. Default: `<queue>-worker`. Pods in one group share the work. */
  group?: string;
  /** Recurring-job key (jobs only). Default: the queue name. */
  jobId?: string;
}

/** When a scheduled job fires: a cron pattern or a fixed interval. */
export type JobSchedule =
  | { cron: string; intervalSeconds?: never }
  | { intervalSeconds: number; cron?: never };

/** What `run` of a scheduled job receives. */
export interface JobRunContext {
  /** The plugin's own logger. */
  logger: Logger;
}

/**
 * The persisted half of a scheduled job: everything but the work. Export it
 * from the plugin so a test can pin the strings it resolves to.
 */
export type JobSpec = JobSchedule & {
  /**
   * The job's id within its plugin. Also the dispatch key when several jobs
   * share one pinned queue, so keep it stable.
   */
  id: string;
  /**
   * Extra attempts after a failure. Default 0: a failure is logged and the
   * next tick is the retry. With a value above 0 a failing run is logged and
   * rethrown so the queue retries it.
   */
  retries?: number;
  /** Pin the persisted names of a job that predates the naming convention. */
  names?: JobNames;
};

/**
 * A job that runs ONCE per tick across the whole cluster (every pod consumes
 * the same queue in one consumer group; the schedule is keyed, so N pods keep
 * exactly one schedule).
 */
export type JobDefinition = JobSpec & {
  /** The work. Failures are caught and logged by the framework. */
  run: (context: JobRunContext) => Promise<void>;
};

/** The persisted half of a queue worker: everything but the handler. */
export interface WorkerSpec {
  /** The worker's id within its plugin. */
  id: string;
  /**
   * Extra attempts after a failure (the queue default, 3, when omitted). A
   * failing handler is logged and rethrown so the queue can retry it.
   */
  retries?: number;
  /** Pin the persisted names of a worker that predates the naming convention. */
  names?: Pick<JobNames, "queue" | "group">;
}

/** A queue worker: processes jobs somebody enqueues, once per job cluster-wide. */
export interface WorkerDefinition<T> extends WorkerSpec {
  /** Process one job. */
  handler: (data: T, job: QueueJob<T>) => Promise<void>;
}

/** What `env.registerWorker` returns. */
export interface WorkerHandle<T> {
  /** Put one job on the worker's queue. */
  enqueue: (
    data: T,
    options?: {
      priority?: number;
      /** Seconds before the job becomes available. */
      startDelay?: number;
      /** Dedupe key: a job with this id that already exists is not added twice. */
      jobId?: string;
    },
  ) => Promise<string>;
  /** The worker's queue, for advanced use (recurring schedules per record, stats). */
  queue: Queue<T>;
}

/** The persisted strings a job or worker resolves to. */
export interface ResolvedJobNames {
  queue: string;
  group: string;
  jobId: string;
}

/**
 * Resolve the persisted names of a job or worker. Pure: the same function the
 * framework uses at boot, exported so a test can pin every string.
 */
export function resolveJobNames({
  pluginId,
  id,
  names,
}: {
  pluginId: string;
  id: string;
  names?: JobNames;
}): ResolvedJobNames {
  const queue = names?.queue ?? `${pluginId}-${id}`;
  return {
    queue,
    group: names?.group ?? `${queue}-worker`,
    jobId: names?.jobId ?? queue,
  };
}

/**
 * The payload a scheduled job is stored with: its id, the dispatch key when
 * several jobs share one queue.
 */
export interface JobPayload {
  job: string;
}

/**
 * The shape of `env.registerWorker`, for code that registers a worker but is
 * handed the registrar (so a test can supply its own).
 */
export type WorkerRegistrar = <T>(
  worker: WorkerDefinition<T>,
) => WorkerHandle<T>;
