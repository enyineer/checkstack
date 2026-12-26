import type { Logger } from "@checkstack/common";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import {
  UnrecoverableJobError,
  type Queue,
  type NameSchedules,
  type QueueJob,
} from "@checkstack/queue-api";
import { isStale, type StaleAfter, type WorkOutcome } from "./staleness";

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
   * What the job does, in plain words, for the list of jobs: "Delete unused
   * files". Starts with a verb, no plugin or package name. Not stored: it can be
   * changed at any time.
   */
  label: string;
  /**
   * Extra attempts after a failure. Default 0: a failure is logged and the
   * next tick is the retry. With a value above 0 a failing run is logged and
   * rethrown so the queue retries it.
   */
  retries?: number;
  /**
   * How late a run may start, see {@link StaleAfter}. A late run is what is left
   * of the ticks while no instance was up. Most jobs look at the present and
   * should run late too; set it for one that says something about its time, like
   * a report.
   * @default "never"
   */
  staleAfterSeconds?: StaleAfter;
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
   * What one job does, in plain words, for the list of jobs: "Make a phone
   * call". Starts with a verb, no plugin or package name. Not stored: it can be
   * changed at any time.
   */
  label: string;
  /**
   * Extra attempts after a failure (the queue default, 3, when omitted). A
   * failing handler is logged and rethrown so the queue can retry it.
   */
  retries?: number;
  /**
   * How old a job may be and still run, see {@link StaleAfter}. Required,
   * because only the plugin knows: use {@link OUTWARD_STALE_AFTER_SECONDS} when
   * the work tells somebody or starts something, `"never"` when it cleans up or
   * brings data in line. A job that is older is skipped and counted on the queue
   * page.
   */
  staleAfterSeconds: StaleAfter;
  /** Pin the persisted names of a worker that predates the naming convention. */
  names?: Pick<JobNames, "queue" | "group">;
}

/**
 * A queue worker: processes jobs somebody enqueues, once per job cluster-wide.
 *
 * `payload` is REQUIRED: queue data is persisted (Redis) and crosses pods and
 * releases, so a job can reach a handler that was deployed after it was
 * enqueued. The framework parses every job with `payload` before `handler`
 * runs, and `T` is inferred from it, so the handler's data type and the
 * runtime check cannot drift. A job whose data does not parse is logged (worker
 * id, queue, job id, issues) and moved to `failed` without retries.
 *
 * Keep the schema accepting every shape an older release may still have
 * queued (an added field is `.optional()` or has a `.default()`), or a deploy
 * strands the jobs already in the queue.
 */
export interface WorkerDefinition<T> extends WorkerSpec {
  /** Zod schema of the job data; the handler's `data` type is inferred from it. */
  payload: z.ZodType<T>;
  /**
   * For a worker with one recurring schedule per record: what each schedule
   * works on, by schedule id ("acme/platform"). The list of jobs puts it after
   * `label`; without it all of them read the same. Called for the schedules on
   * screen when somebody opens the list, so read the names in one query.
   */
  nameSchedules?: NameSchedules;
  /**
   * Process one job, with data already parsed by `payload`. Return `"stale"` when
   * the handler itself found the work too old and left it: it is counted like
   * one `staleAfterSeconds` stopped.
   */
  handler: (args: { data: T; job: QueueJob<T> }) => Promise<WorkOutcome>;
}

/** What `env.registerWorker` returns. */
export interface WorkerHandle<T> {
  /** Put one job on the worker's queue. */
  enqueue: (args: {
    data: T;
    priority?: number;
    /** Seconds before the job becomes available. */
    startDelay?: number;
    /** Dedupe key: a job with this id that already exists is not added twice. */
    jobId?: string;
  }) => Promise<string>;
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
 * several jobs share one queue. A schedule written before the dispatch key
 * existed carries `{}`, so `job` is optional on read.
 */
export const JobPayloadSchema = z.object({ job: z.string().optional() });

/** What `registerJob` stores with a schedule (always with the dispatch key). */
export type JobPayload = Required<z.infer<typeof JobPayloadSchema>>;

/**
 * The shape of `env.registerWorker`, for code that registers a worker but is
 * handed the registrar (so a test can supply its own).
 */
export type WorkerRegistrar = <T>(
  worker: WorkerDefinition<T>,
) => WorkerHandle<T>;

/**
 * A registered worker with its payload type erased, for a registry that holds
 * workers of many payload types. `run` closes over the typed definition: it
 * parses the persisted job data with the worker's `payload` schema and only
 * then calls the typed handler, so erasing `T` here loses no check.
 */
export interface ErasedWorker {
  id: string;
  /** Resolves to `"stale"` for a job that was too old and not run. */
  run: (args: { job: QueueJob<unknown>; logger: Logger }) => Promise<WorkOutcome>;
}

/**
 * Erase a typed worker definition into an {@link ErasedWorker}: the ONE place
 * a worker's `T` is dropped. Every job is parsed with `definition.payload`
 * first; data that does not parse (a shape no release of this worker accepts)
 * is logged with the worker, queue and job id and thrown as an
 * `UnrecoverableJobError`, so the queue moves it to `failed` instead of
 * retrying a job that can never succeed. A failing handler is logged and
 * rethrown so the queue can retry it.
 */
export function eraseWorker<T>({
  definition,
  queue,
}: {
  definition: WorkerDefinition<T>;
  /** The resolved queue name, for the log line. */
  queue: string;
}): ErasedWorker {
  return {
    id: definition.id,
    run: async ({ job, logger }) => {
      const { staleAfterSeconds } = definition;
      if (isStale({ since: job.dueAt, staleAfterSeconds })) return "stale";
      const parsed = definition.payload.safeParse(job.data);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .map(
            (issue) =>
              `${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`,
          )
          .join("; ");
        const message = `Worker '${definition.id}' (queue '${queue}') received job '${job.id}' whose data does not match its payload schema; moved to failed without retry. Issues: ${issues}`;
        logger.error(message);
        throw new UnrecoverableJobError({ message, cause: parsed.error });
      }
      try {
        return await definition.handler({
          data: parsed.data,
          job: { ...job, data: parsed.data },
        });
      } catch (error) {
        logger.error(
          `Worker '${definition.id}' failed: ${extractErrorMessage(error)}`,
          error,
        );
        throw error;
      }
    },
  };
}
