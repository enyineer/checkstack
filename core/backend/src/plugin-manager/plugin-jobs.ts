import type {
  JobDefinition,
  JobPayload,
  Logger,
  WorkerDefinition,
  WorkerHandle,
} from "@checkstack/backend-api";
import { resolveJobNames } from "@checkstack/backend-api";
import type { Queue, QueueJob, QueueManager } from "@checkstack/queue-api";
import { extractErrorMessage } from "@checkstack/common";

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
   * only registrations not yet activated are started. Failures are logged,
   * never thrown, so one bad queue cannot stop the platform booting.
   */
  activate: () => Promise<void>;
  /** The persisted strings of every registration, for diagnostics and tests. */
  describe: () => RegisteredQueue[];
  /**
   * Stop this plugin's jobs and workers (the plugin is being uninstalled):
   * cancel the recurring schedules of its jobs (cluster-wide, idempotent) and
   * make its consumers drop whatever they are still handed. A later
   * `createPluginJobs` for the same plugin (a reinstall) takes the queues over.
   */
  deactivate: () => Promise<void>;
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
  worker?: WorkerDefinition<unknown>;
  consuming: boolean;
  /** Set by `deactivate`; a stopped binding's consumer drops its jobs. */
  stopped: boolean;
}

/**
 * The newest binding per (plugin, queue, group). A consumer started by an older
 * `createPluginJobs` of the same plugin (before an uninstall) cannot be removed
 * from the queue, so it dispatches to whichever binding is live now: a
 * reinstall's jobs run, an uninstalled plugin's are dropped.
 */
const liveBindings = new Map<string, Binding>();

function liveKey({
  pluginId,
  binding,
}: {
  pluginId: string;
  binding: Binding;
}): string {
  return `${pluginId}\u0000${binding.queue}\u0000${binding.group}`;
}

function hasJobKey(data: unknown): data is JobPayload {
  return (
    typeof data === "object" &&
    data !== null &&
    typeof (data as { job?: unknown }).job === "string"
  );
}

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

  const requireQueueManager = (): QueueManager => {
    if (!queueManager) {
      throw new Error(
        `Plugin '${pluginId}' used a job or worker but the queue manager is not available.`,
      );
    }
    return queueManager;
  };

  const claimId = ({ kind, id }: { kind: string; id: string }) => {
    if (id.length === 0) {
      throw new Error(`Plugin '${pluginId}': a ${kind} needs a non-empty id.`);
    }
    if (claimedIds.has(id)) {
      throw new Error(
        `Plugin '${pluginId}' registered the job or worker id '${id}' twice.`,
      );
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
        throw new Error(
          `Plugin '${pluginId}': jobs sharing queue '${queue}' and group '${group}' must declare the same retries (found ${existing.retries ?? "default"} and ${retries ?? "default"}).`,
        );
      }
      return existing;
    }
    const created: Binding = {
      queue,
      group,
      retries,
      jobs: new Map(),
      consuming: false,
      stopped: false,
    };
    bindings.set(key, created);
    liveBindings.set(liveKey({ pluginId, binding: created }), created);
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
      throw new Error(
        `Plugin '${pluginId}': queue '${names.queue}' already belongs to worker '${binding.worker.id}'; a job cannot share it.`,
      );
    }
    for (const entry of binding.jobs.values()) {
      if (entry.jobId === names.jobId) {
        throw new Error(
          `Plugin '${pluginId}': jobs '${entry.definition.id}' and '${definition.id}' resolve to the same recurring-job key '${names.jobId}'.`,
        );
      }
    }
    binding.jobs.set(definition.id, {
      definition,
      jobId: names.jobId,
      scheduled: false,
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
      throw new Error(
        `Plugin '${pluginId}': queue '${queue}' (group '${group}') is already in use; a worker needs its own queue.`,
      );
    }
    binding.worker = definition as unknown as WorkerDefinition<unknown>;
    if (activated) void activate();
    const queueOf = () => requireQueueManager().getQueue<T>(queue);
    return {
      enqueue: (data, options) => queueOf().enqueue(data, options),
      get queue(): Queue<T> {
        return queueOf();
      },
    };
  };

  const consumerFor = ({
    binding,
    logger,
  }: {
    binding: Binding;
    logger: Logger;
  }): ((job: QueueJob<unknown>) => Promise<void>) => {
    const key = liveKey({ pluginId, binding });
    const dispatch = dispatchFor({ binding, logger });
    return async (job) => {
      const live = liveBindings.get(key);
      if (!live || live.stopped) return;
      if (live !== binding) {
        await dispatchFor({ binding: live, logger })(job);
        return;
      }
      await dispatch(job);
    };
  };

  const dispatchFor = ({
    binding,
    logger,
  }: {
    binding: Binding;
    logger: Logger;
  }): ((job: QueueJob<unknown>) => Promise<void>) => {
    if (binding.worker) {
      const worker = binding.worker;
      return async (job) => {
        try {
          await worker.handler(job.data, job);
        } catch (error) {
          logger.error(
            `Worker '${worker.id}' failed: ${extractErrorMessage(error)}`,
            error,
          );
          throw error;
        }
      };
    }
    return async (job) => {
      // A schedule written before the dispatch key existed carries `{}`. With
      // a single job on the queue there is nothing to dispatch.
      const key = hasJobKey(job.data) ? job.data.job : undefined;
      const entry =
        key === undefined
          ? binding.jobs.size === 1
            ? [...binding.jobs.values()][0]
            : undefined
          : binding.jobs.get(key);
      if (!entry) {
        logger.warn(
          `Queue '${binding.queue}' delivered a job no registered job claims (key: ${key ?? "none"}); skipped.`,
        );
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
      await queue.cancelRecurring(jobId);
      logger.info(
        `Cancelled orphaned schedule '${jobId}' on queue '${binding.queue}': no job of plugin '${pluginId}' claims it any more.`,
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
    if (!binding.consuming) {
      await queue.consume(consumerFor({ binding, logger }), {
        consumerGroup: binding.group,
        ...(binding.retries === undefined
          ? {}
          : { maxRetries: binding.retries }),
      });
      binding.consuming = true;
    }
    for (const entry of binding.jobs.values()) {
      if (entry.scheduled) continue;
      const definition = entry.definition;
      const payload: JobPayload = { job: definition.id };
      await queue.scheduleRecurring(payload, {
        jobId: entry.jobId,
        ...(definition.cron === undefined
          ? { intervalSeconds: definition.intervalSeconds }
          : { cronPattern: definition.cron }),
      } as Parameters<Queue<unknown>["scheduleRecurring"]>[1]);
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
      let logger: Logger | undefined;
      for (const binding of bindings.values()) {
        if (binding.stopped) continue;
        const pending =
          !binding.consuming ||
          [...binding.jobs.values()].some((entry) => !entry.scheduled);
        if (!pending) continue;
        try {
          logger ??= await getLogger();
          await activateBinding({ binding, logger });
        } catch (error) {
          (logger ?? console).error(
            `Plugin '${pluginId}': could not start queue '${binding.queue}' (group '${binding.group}'): ${extractErrorMessage(error)}`,
            error,
          );
        }
      }
    });
    return activating;
  };

  const deactivate = async (): Promise<void> => {
    await activating.catch(() => {});
    for (const binding of bindings.values()) {
      binding.stopped = true;
      const key = liveKey({ pluginId, binding });
      if (liveBindings.get(key) === binding) liveBindings.delete(key);
      if (!queueManager) continue;
      const queue = queueManager.getQueue<unknown>(binding.queue);
      for (const entry of binding.jobs.values()) {
        if (!entry.scheduled) continue;
        await queue.cancelRecurring(entry.jobId);
        entry.scheduled = false;
      }
    }
  };

  return {
    registerJob,
    registerWorker,
    activate,
    deactivate,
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
