import type {
  ErasedWorker,
  JobDefinition,
  JobPayload,
  Logger,
  WorkerDefinition,
  WorkerHandle,
} from "@checkstack/backend-api";
import {
  JobPayloadSchema,
  eraseWorker,
  isStale,
  resolveJobNames,
} from "@checkstack/backend-api";
import type {
  JobLabel,
  Queue,
  QueueJob,
  QueueManager,
  QueueSubscription,
} from "@checkstack/queue-api";
import { extractErrorMessage, pluginError } from "@checkstack/common";

/**
 * Per-plugin registry behind `env.registerJob` and `env.registerWorker`.
 *
 * Registrations are collected while the plugin registers and initializes and
 * ACTIVATED once every plugin has initialized (the queue backends exist by
 * then). One consumer is started per (queue, consumer group), so several jobs
 * that pin the same queue share it and are told apart by their payload
 * (`{ job: <id> }`). The persisted names are the ones the plugin pinned or the
 * convention derives; nothing here invents a string.
 *
 * Cluster behaviour: every pod runs this and consumes in the SAME consumer
 * group, so one pod gets each tick; `scheduleRecurring` is keyed, so N pods
 * keep exactly one schedule.
 */
export interface PluginJobs {
  registerJob: (job: JobDefinition) => void;
  registerWorker: <T>(worker: WorkerDefinition<T>) => WorkerHandle<T>;
  /**
   * Start the consumers and schedule the jobs registered so far. Idempotent:
   * only registrations not yet activated are started. A failure is logged,
   * never thrown, and tried again in the background: the queue backend may
   * start a moment later than the platform.
   */
  activate: () => Promise<void>;
  /** The persisted strings of every registration, for diagnostics and tests. */
  describe: () => RegisteredQueue[];
  /**
   * Stop this plugin's jobs and workers in this process.
   *
   * An uninstall also cancels the recurring schedules of its jobs and discards
   * what waits for its consumers. Cluster-wide and idempotent: every pod does
   * it. An upgrade keeps both: other pods still run the old version on them,
   * and the next version picks the waiting jobs up. {@link cancelSchedules}
   * removes the schedules it dropped.
   */
  deactivate: (args: { reason: "uninstall" | "upgrade" }) => Promise<void>;
  /** Cancel the given schedules (what {@link describe} lists). */
  cancelSchedules: (args: { queues: readonly RegisteredQueue[] }) => Promise<void>;
}

/** One consumer binding: a queue + consumer group and what runs on it. */
export interface RegisteredQueue {
  queue: string;
  group: string;
  kind: "jobs" | "worker";
  jobs: Array<{ id: string; jobId: string }>;
}

interface JobEntry {
  definition: JobDefinition;
  jobId: string;
  scheduled: boolean;
}

interface Binding {
  queue: string;
  group: string;
  retries: number | undefined;
  jobs: Map<string, JobEntry>;
  worker?: ErasedWorker;
  /** Set while this binding consumes. */
  subscription?: QueueSubscription;
  stopped: boolean;
}

/** How long to wait before starting a failed queue again: doubles up to a minute. */
const FIRST_RETRY_MS = 2000;
const LAST_RETRY_MS = 60_000;

async function runJobSafely({
  entry,
  logger,
}: {
  entry: JobEntry;
  logger: Logger;
}) {
  try {
    await entry.definition.run({ logger });
  } catch (error) {
    logger.error(
      `Job '${entry.definition.id}' failed: ${extractErrorMessage(error)}`,
      error,
    );
    // With retries the queue needs the failure to retry; without, the next
    // tick is the retry and the failure stays in the log.
    if ((entry.definition.retries ?? 0) > 0) throw error;
  }
}

export function createPluginJobs({
  pluginId,
  queueManager,
  getLogger,
}: {
  pluginId: string;
  /** Undefined only in tests that never activate or enqueue. */
  queueManager: QueueManager | undefined;
  getLogger: () => Promise<Logger>;
}): PluginJobs {
  const bindings = new Map<string, Binding>();
  const claimedIds = new Set<string>();
  let activated = false;
  let activating: Promise<void> = Promise.resolve();
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = FIRST_RETRY_MS;

  const requireQueueManager = (): QueueManager => {
    if (!queueManager) {
      throw pluginError({ code: "CSP505", message: `Plugin '${pluginId}' used a job or worker but the queue manager is not available.` });
    }
    return queueManager;
  };

  const nameJob = (label: JobLabel) => queueManager?.labelJobs([label]);

  const claimId = ({ kind, id }: { kind: string; id: string }) => {
    if (id.length === 0) {
      throw pluginError({ code: "CSP503", message: `Plugin '${pluginId}': a ${kind} needs a non-empty id.` });
    }
    if (claimedIds.has(id)) {
      throw pluginError({ code: "CSP503", message: `Plugin '${pluginId}' registered the job or worker id '${id}' twice.` });
    }
    claimedIds.add(id);
  };

  const bindingFor = ({
    queue,
    group,
    retries,
  }: {
    queue: string;
    group: string;
    retries: number | undefined;
  }): Binding => {
    const key = `${queue}\u0000${group}`;
    const existing = bindings.get(key);
    if (existing) {
      // A worker owns this queue: the caller reports that clearer conflict.
      if (existing.retries !== retries && !existing.worker) {
        throw pluginError({ code: "CSP504", message: `Plugin '${pluginId}': jobs sharing queue '${queue}' and group '${group}' must declare the same retries (found ${existing.retries ?? "default"} and ${retries ?? "default"}).` });
      }
      return existing;
    }
    const created: Binding = {
      queue,
      group,
      retries,
      jobs: new Map(),
      stopped: false,
    };
    bindings.set(key, created);
    return created;
  };

  const registerJob = (definition: JobDefinition) => {
    claimId({ kind: "job", id: definition.id });
    const names = resolveJobNames({
      pluginId,
      id: definition.id,
      names: definition.names,
    });
    const binding = bindingFor({
      queue: names.queue,
      group: names.group,
      retries: definition.retries ?? 0,
    });
    if (binding.worker) {
      throw pluginError({ code: "CSP504", message: `Plugin '${pluginId}': queue '${names.queue}' already belongs to worker '${binding.worker.id}'; a job cannot share it.` });
    }
    for (const entry of binding.jobs.values()) {
      if (entry.jobId === names.jobId) {
        throw pluginError({ code: "CSP504", message: `Plugin '${pluginId}': jobs '${entry.definition.id}' and '${definition.id}' resolve to the same recurring-job key '${names.jobId}'.` });
      }
    }
    binding.jobs.set(definition.id, {
      definition,
      jobId: names.jobId,
      scheduled: false,
    });
    nameJob({
      queue: names.queue,
      consumerGroup: names.group,
      scheduleId: names.jobId,
      label: definition.label,
    });
    if (activated) void activate();
  };

  const registerWorker = <T,>(
    definition: WorkerDefinition<T>,
  ): WorkerHandle<T> => {
    claimId({ kind: "worker", id: definition.id });
    const { queue, group } = resolveJobNames({
      pluginId,
      id: definition.id,
      names: definition.names,
    });
    const binding = bindingFor({ queue, group, retries: definition.retries });
    if (binding.worker || binding.jobs.size > 0) {
      throw pluginError({ code: "CSP504", message: `Plugin '${pluginId}': queue '${queue}' (group '${group}') is already in use; a worker needs its own queue.` });
    }
    binding.worker = eraseWorker({ definition, queue });
    nameJob({ queue, consumerGroup: group, label: definition.label });
    if (activated) void activate();
    const queueOf = () => requireQueueManager().getQueue<T>(queue);
    return {
      enqueue: ({ data, ...options }) => queueOf().enqueue({ data, options }),
      get queue(): Queue<T> {
        return queueOf();
      },
    };
  };

  const dispatchFor = ({
    binding,
    logger,
  }: {
    binding: Binding;
    logger: Logger;
  }): ((job: QueueJob<unknown>) => Promise<void>) => {
    const skip = ({ job }: { job: QueueJob<unknown> }) =>
      requireQueueManager().recordSkippedJob({
        queue: binding.queue,
        consumerGroup: binding.group,
        dueAt: job.dueAt,
      });
    if (binding.worker) {
      const worker = binding.worker;
      return async (job) => {
        if ((await worker.run({ job, logger })) === "stale") skip({ job });
      };
    }
    return async (job) => {
      // A schedule written before the dispatch key existed carries `{}`. With
      // a single job on the queue there is nothing to dispatch.
      const stored = JobPayloadSchema.safeParse(job.data);
      const key = stored.success ? stored.data.job : undefined;
      const onQueue = [...bindings.values()]
        .filter((other) => other.queue === binding.queue)
        .flatMap((other) => [...other.jobs.values()]);
      const entry =
        key === undefined
          ? onQueue.length === 1
            ? onQueue[0]
            : undefined
          : binding.jobs.get(key);
      // Every group of a queue receives every tick: another group runs this one.
      if (!entry && onQueue.some((other) => other.definition.id === key)) return;
      if (!entry) {
        logger.warn(
          `Queue '${binding.queue}' delivered a job no registered job claims (key: ${key ?? "none"}); skipped.`,
        );
        return;
      }
      const { staleAfterSeconds = "never" } = entry.definition;
      if (isStale({ since: job.dueAt, staleAfterSeconds })) {
        skip({ job });
        return;
      }
      await runJobSafely({ entry, logger });
    };
  };

  /** Cancel recurring jobs this plugin once scheduled that no job claims now. */
  const cancelOrphans = async ({
    queue,
    binding,
    logger,
  }: {
    queue: Queue<unknown>;
    binding: Binding;
    logger: Logger;
  }) => {
    const claimed = new Set<string>();
    for (const candidate of bindings.values()) {
      if (candidate.queue !== binding.queue) continue;
      for (const entry of candidate.jobs.values()) claimed.add(entry.jobId);
    }
    const existing = await queue.listRecurringJobs();
    const orphans = existing.filter(
      (jobId) =>
        !claimed.has(jobId) &&
        (jobId.startsWith(`${pluginId}-`) || jobId.startsWith(binding.queue)),
    );
    for (const jobId of orphans) {
      await queue.cancelRecurring({ jobId });
      logger.info(
        `Canceled orphaned schedule '${jobId}' on queue '${binding.queue}': no job of plugin '${pluginId}' claims it any more.`,
      );
    }
  };

  const activateBinding = async ({
    binding,
    logger,
  }: {
    binding: Binding;
    logger: Logger;
  }) => {
    const queue = requireQueueManager().getQueue<unknown>(binding.queue);
    if (!binding.subscription) {
      binding.subscription = await queue.consume({
        consumer: dispatchFor({ binding, logger }),
        options: {
          consumerGroup: binding.group,
          ...(binding.retries === undefined
            ? {}
            : { maxRetries: binding.retries }),
        },
      });
    }
    for (const entry of binding.jobs.values()) {
      if (entry.scheduled) continue;
      const definition = entry.definition;
      const payload: JobPayload = { job: definition.id };
      await queue.scheduleRecurring(
        { data: payload, options: definition.cron === undefined
          ? { jobId: entry.jobId, intervalSeconds: definition.intervalSeconds }
          : { jobId: entry.jobId, cronPattern: definition.cron } },
      );
      entry.scheduled = true;
    }
    if (binding.jobs.size > 0) {
      await cancelOrphans({ queue, binding, logger });
    }
  };

  const activate = (): Promise<void> => {
    activated = true;
    // Serialize: a registration made while an activation runs is picked up by
    // the next pass instead of racing it.
    activating = activating.then(async () => {
      let failed = false;
      let logger: Logger | undefined;
      for (const binding of bindings.values()) {
        if (binding.stopped) continue;
        const pending =
          !binding.subscription ||
          [...binding.jobs.values()].some((entry) => !entry.scheduled);
        if (!pending) continue;
        try {
          logger ??= await getLogger();
          await activateBinding({ binding, logger });
        } catch (error) {
          failed = true;
          (logger ?? console).error(
            `Plugin '${pluginId}': could not start queue '${binding.queue}' (group '${binding.group}'): ${extractErrorMessage(error)}`,
            error,
          );
        }
      }
      clearTimeout(retryTimer);
      if (failed) {
        retryTimer = setTimeout(() => void activate(), retryMs);
        retryTimer.unref?.();
        retryMs = Math.min(retryMs * 2, LAST_RETRY_MS);
      } else {
        retryMs = FIRST_RETRY_MS;
      }
    });
    return activating;
  };

  const deactivate = async ({
    reason,
  }: {
    reason: "uninstall" | "upgrade";
  }): Promise<void> => {
    await activating.catch(() => {});
    clearTimeout(retryTimer);
    for (const binding of bindings.values()) {
      binding.stopped = true;
      if (queueManager && reason === "uninstall") {
        const queue = queueManager.getQueue<unknown>(binding.queue);
        for (const entry of binding.jobs.values()) {
          if (!entry.scheduled) continue;
          await queue.cancelRecurring({ jobId: entry.jobId });
          entry.scheduled = false;
        }
      }
      await binding.subscription?.close({ deleteGroup: reason === "uninstall" });
      binding.subscription = undefined;
    }
  };

  return {
    registerJob,
    registerWorker,
    activate,
    deactivate,
    cancelSchedules: async ({ queues }) => {
      for (const { queue, jobs } of queues) {
        for (const { jobId } of jobs) {
          await requireQueueManager()
            .getQueue<unknown>(queue)
            .cancelRecurring({ jobId });
        }
      }
    },
    describe: () =>
      [...bindings.values()].map((binding) => ({
        queue: binding.queue,
        group: binding.group,
        kind: binding.worker ? ("worker" as const) : ("jobs" as const),
        jobs: [...binding.jobs.entries()].map(([id, entry]) => ({
          id,
          jobId: entry.jobId,
        })),
      })),
  };
}
