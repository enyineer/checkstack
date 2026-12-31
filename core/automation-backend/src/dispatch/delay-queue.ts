/**
 * Queue consumers that resume runs suspended for a time: by a `delay` action, or
 * by a step that runs again after it failed for now.
 *
 * The dispatch engine persists a wait lock of `kind: "delay"` / `"retry"` and
 * enqueues a job with the matching `startDelay`. When the scheduler fires the
 * job, the consumer:
 *
 *   1. Loads the wait lock; bails if it's been deleted (e.g. by the
 *      stalled sweeper or a cancelled run).
 *   2. Loads the run + its automation definition.
 *   3. Calls `resumeRun` — which claims the run, so a concurrent sweeper /
 *      consumer can't double-fire, and deletes the wait lock once the run goes
 *      on. A failure before that leaves the wait for the next attempt.
 */
import type { WorkerDefinition, WorkerSpec } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { z } from "zod";
import { delayResumeWorker, stepRetryWorker } from "../jobs";

import type { AutomationStore } from "../automation-store";
import type { DelayResumeJob } from "./engine";
import { resumeWait } from "./resume-wait";
import { isTooLate } from "./staleness";
import type { DispatchDeps } from "./types";

export interface DelayQueueConsumerArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  logger: Logger;
}

export function createDelayQueueWorker(
  args: DelayQueueConsumerArgs,
): WorkerDefinition<DelayResumeJob> {
  return createResumeWorker({ ...args, spec: delayResumeWorker });
}

/** Runs a step again that failed for now. */
export function createStepRetryQueueWorker(
  args: DelayQueueConsumerArgs,
): WorkerDefinition<DelayResumeJob> {
  return createResumeWorker({ ...args, spec: stepRetryWorker });
}

function createResumeWorker({
  spec,
  ...args
}: DelayQueueConsumerArgs & {
  spec: WorkerSpec;
}): WorkerDefinition<DelayResumeJob> {
  return {
    ...spec,
    // Parsed before the handler runs; typed against `DelayResumeJob`.
    payload: z.object({ runId: z.string(), waitLockId: z.string() }),
    handler: async ({ data, job }) => {
      const { waitLockId } = data;
      const lock = await args.deps.runStore.loadWaitLock(waitLockId);
      if (!lock) {
        args.logger.debug(
          `${spec.id}: wait lock ${waitLockId} no longer exists (run canceled or already resumed)`,
        );
        return;
      }
      const dueAt = lock.timeoutAt ?? job.dueAt;
      await resumeWait({ ...args, lock, dueAt });
      return isTooLate({ since: dueAt }) ? "stale" : undefined;
    },
  };
}
