/**
 * `wait_until` timeout-timer consumer (reactive automation engine §7).
 *
 * A reactive `wait_until` is event-driven: a relevant `ENTITY_CHANGED` wakes
 * it via Stage 1. The ONLY queue job a suspended wait holds is a single
 * timeout timer scheduled at `timeoutAt` (when a timeout is configured) —
 * NOT a poll loop. When that timer fires this consumer runs `checkWaitUntil`,
 * which re-evaluates the condition one last time and then applies the
 * continue/fail-on-timeout policy.
 *
 * Idempotent: `checkWaitUntil` deletes the lock before resuming and
 * `resumeRun` takes the per-run advisory lock, so a wake that already
 * resumed the run makes this a no-op (`loadWaitLock` finds nothing).
 * Mirrors the delay / dwell consumer wiring.
 */
import type { WorkerDefinition } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { z } from "zod";
import { waitTimeoutWorker } from "../jobs";

import type { AutomationStore } from "../automation-store";
import {
  checkWaitUntil,
  type WaitTimeoutJob,
} from "./engine";
import { isTooLate } from "./staleness";
import type { DispatchDeps } from "./types";

export interface WaitTimeoutQueueConsumerArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  logger: Logger;
}

export function createWaitTimeoutQueueWorker(
  args: WaitTimeoutQueueConsumerArgs,
): WorkerDefinition<WaitTimeoutJob> {
  return {
    ...waitTimeoutWorker,
    // Parsed before the handler runs; typed against `WaitTimeoutJob`.
    payload: z.object({ runId: z.string(), waitLockId: z.string() }),
    handler: async ({ data }) => {
      const { runId, waitLockId } = data;
      const lock = await args.deps.runStore.loadWaitLock(waitLockId);
      if (!lock || lock.kind !== "until") {
        args.logger.debug(
          `wait-timeout: lock ${waitLockId} gone (woken / canceled)`,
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
          "automation deleted while run was suspended on wait_until",
        );
        await args.deps.runStateStore.clear(runId);
        return;
      }

      await checkWaitUntil(args.deps, {
        runId,
        waitLockId,
        automation: {
          id: automation.id,
          name: automation.name,
          status: automation.status,
          definition: automation.definition,
          runAs: automation.runAs ?? null,
        },
      });
      return lock.timeoutAt && isTooLate({ since: lock.timeoutAt })
        ? "stale"
        : undefined;
    },
  };
}
