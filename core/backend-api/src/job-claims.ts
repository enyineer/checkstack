import { extractErrorMessage } from "@checkstack/common";
import { pluginError } from "@checkstack/common/host";
import { parseCron } from "@checkstack/queue-api";
import {
  resolveJobNames,
  type JobDefinition,
  type ResolvedJobNames,
  type WorkerSpec,
} from "./jobs";

interface ClaimedQueue {
  retries: number | undefined;
  /** jobId -> the job that claims it. */
  jobs: Map<string, string>;
  worker?: string;
}

/** What one plugin's jobs and workers have claimed so far. */
export interface JobClaims {
  /** Claim a job's names; throws when the host would refuse the job. */
  job(definition: JobDefinition): ResolvedJobNames;
  /** Claim a worker's names; throws when the host would refuse the worker. */
  worker(definition: WorkerSpec): ResolvedJobNames;
}

/**
 * The rules for the jobs and workers of ONE plugin, without a queue: an id is
 * used once, a worker has a queue to itself, jobs that share a queue agree on
 * their retries and have schedules of their own, and a cron pattern parses.
 *
 * The host and `createTestPlugin` both use it, so a unit test fails where a real
 * instance refuses to start.
 */
export function createJobClaims({ pluginId }: { pluginId: string }): JobClaims {
  const ids = new Set<string>();
  const queues = new Map<string, ClaimedQueue>();

  const claimId = ({ kind, id }: { kind: string; id: string }): void => {
    if (id.length === 0) {
      throw pluginError({
        code: "CSP503",
        message: `Plugin '${pluginId}': a ${kind} needs a non-empty id.`,
      });
    }
    if (ids.has(id)) {
      throw pluginError({
        code: "CSP503",
        message: `Plugin '${pluginId}' registered the job or worker id '${id}' twice.`,
      });
    }
    ids.add(id);
  };

  return {
    job: (definition) => {
      const { id } = definition;
      claimId({ kind: "job", id });
      if (definition.cron !== undefined) {
        try {
          parseCron({ cronPattern: definition.cron });
        } catch (error) {
          throw pluginError({
            code: "CSP503",
            message: `Plugin '${pluginId}' job '${id}' has the invalid cron pattern "${definition.cron}": ${extractErrorMessage(error)}`,
            cause: error,
          });
        }
      }
      const names = resolveJobNames({ pluginId, id, names: definition.names });
      const key = `${names.queue}\u0000${names.group}`;
      const retries = definition.retries ?? 0;
      const queue: ClaimedQueue = queues.get(key) ?? { retries, jobs: new Map() };
      if (queue.worker !== undefined) {
        throw pluginError({
          code: "CSP504",
          message: `Plugin '${pluginId}': queue '${names.queue}' already belongs to worker '${queue.worker}'; a job cannot share it.`,
        });
      }
      if (queue.retries !== retries) {
        throw pluginError({
          code: "CSP504",
          message: `Plugin '${pluginId}': jobs sharing queue '${names.queue}' and group '${names.group}' must declare the same retries (found ${queue.retries ?? "default"} and ${retries}).`,
        });
      }
      const other = queue.jobs.get(names.jobId);
      if (other !== undefined) {
        throw pluginError({
          code: "CSP504",
          message: `Plugin '${pluginId}': jobs '${other}' and '${id}' resolve to the same recurring-job key '${names.jobId}'.`,
        });
      }
      queue.jobs.set(names.jobId, id);
      queues.set(key, queue);
      return names;
    },
    worker: (definition) => {
      const { id } = definition;
      claimId({ kind: "worker", id });
      const names = resolveJobNames({ pluginId, id, names: definition.names });
      const key = `${names.queue}\u0000${names.group}`;
      if (queues.has(key)) {
        throw pluginError({
          code: "CSP504",
          message: `Plugin '${pluginId}': queue '${names.queue}' (group '${names.group}') is already in use; a worker needs its own queue.`,
        });
      }
      queues.set(key, { retries: definition.retries, jobs: new Map(), worker: id });
      return names;
    },
  };
}
