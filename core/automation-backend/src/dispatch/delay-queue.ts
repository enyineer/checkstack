/**
 * Queue consumer that resumes runs suspended by `delay` actions.
 *
 * The dispatch engine's delay primitive persists a wait lock of
 * `kind: "delay"` and enqueues a `automation-delay` job with the
 * configured `startDelay`. When the scheduler fires the job, this
 * consumer:
 *
 *   1. Loads the wait lock; bails if it's been deleted (e.g. by the
 *      stalled sweeper or a cancelled run).
 *   2. Loads the run + its automation definition.
 *   3. Deletes the wait lock.
 *   4. Calls `resumeRun` — which takes the advisory lock so a
 *      concurrent sweeper / consumer can't double-fire.
 */
import type { WorkerDefinition } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { z } from "zod";
import { delayResumeWorker } from "../jobs";

import type { AutomationStore } from "../automation-store";
import {
  resumeRun,
  type DelayResumeJob,
} from "./engine";
import { resolveRunAsAccount } from "./run-as";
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
  return {
    ...delayResumeWorker,
    // Parsed before the handler runs; typed against `DelayResumeJob`.
    payload: z.object({ runId: z.string(), waitLockId: z.string() }),
    handler: async ({ data, job }) => {
      const { runId, waitLockId } = data;
      const lock = await args.deps.runStore.loadWaitLock(waitLockId);
      if (!lock) {
        args.logger.debug(
          `delay-queue: wait lock ${waitLockId} no longer exists (run canceled or already resumed)`,
        );
        return;
      }
      const run = await args.deps.runStore.loadRun(runId);
      if (!run) {
        await args.deps.runStore.deleteWaitLock(waitLockId);
        return;
      }
      const automation = await args.automationStore.getById(run.automationId);
      if (!automation) {
        await args.deps.runStore.deleteWaitLock(waitLockId);
        await args.deps.runStore.updateRunStatus(
          runId,
          "failed",
          "automation deleted while run was suspended on delay",
        );
        await args.deps.runStateStore.clear(runId);
        return;
      }

      // Before the lock goes: a failed lookup leaves the wait to be retried.
      const runAs = await resolveRunAsAccount({
        deps: args.deps,
        runAs: automation.runAs ?? null,
      });
      await args.deps.runStore.deleteWaitLock(waitLockId);
      const dueAt = lock.timeoutAt ?? job.dueAt;
      await resumeRun(args.deps, {
        runId,
        dueAt,
        runAs,
        automation: {
          id: automation.id,
          name: automation.name,
          status: automation.status,
          definition: automation.definition,
          runAs: automation.runAs ?? null,
        },
        waitedAtPath: lock.actionPath,
      });
      return isTooLate({ since: dueAt }) ? "stale" : undefined;
    },
  };
}
