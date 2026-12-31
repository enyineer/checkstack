/**
 * The waiting runs of `queued` mode.
 *
 * A waiting run is an `automation_runs` row with status `pending`: the event is
 * admitted, filtered and checked against the conditions when it arrives, and
 * stored. It starts when no run of its concurrency bucket is running or
 * waiting, the one that arrived first first.
 *
 * Everything lives in Postgres. Starting is decided under the same advisory
 * lock as the arrival of an event, and `pending` -> `running` is one
 * conditional update, so no run starts twice on any number of instances. A
 * queue job does the starting when a run ends; the stalled sweeper asks again,
 * so a lost job or a pod that died in between only costs time.
 */
import { extractErrorMessage } from "@checkstack/common";
import type { QueueManager } from "@checkstack/queue-api";
import type { WorkerDefinition } from "@checkstack/backend-api";
import type { AutomationDefinition } from "@checkstack/automation-common";
import type { Logger } from "@checkstack/common";
import { z } from "zod";

import type { AutomationStore } from "../automation-store";
import { queuedRunStartWorker } from "../jobs";
import { claimQueuedRun } from "./engine";
import { forEachSettled } from "./for-each-settled";
import { loadAutomation } from "./load-automation";
import type { DispatchDeps, RunStore } from "./types";

export const QUEUE_DRAIN_QUEUE_NAME = "automation-queue-drain";

/** Most runs that wait per concurrency bucket. */
export const QUEUE_LIMIT = 100;
/** Most runs that wait per automation, over all context keys. */
export const AUTOMATION_QUEUE_LIMIT = 1000;

export const AUTOMATION_TURNED_OFF_REASON =
  "Canceled: the automation was turned off while this run was waiting.";

export interface QueueDrainJob {
  automationId: string;
}

/** The advisory lock of one concurrency bucket. */
export function concurrencyLockKey({
  automationId,
  scopeKey,
}: {
  automationId: string;
  /** `undefined` / `null` for the whole-automation bucket. */
  scopeKey: string | null | undefined;
}): string {
  return `automation.concurrency:${automationId}:${scopeKey ?? "@@all"}`;
}

/** The context key whose bucket an event counts in; undefined: the whole automation. */
export function concurrencyScopeKey({
  definition,
  contextKey,
}: {
  definition: Pick<AutomationDefinition, "concurrency_scope">;
  contextKey: string | null;
}): string | null | undefined {
  return definition.concurrency_scope === "context_key" ? contextKey : undefined;
}

/** A queue that takes no more runs. */
export interface FullQueue {
  reason: string;
  /** The bucket that is full; absent when the whole automation is. */
  contextKey: string | null | undefined;
}

const LATER_ARE_COUNTED =
  "Later events are only counted on the automation page.";

/** Why a queue takes no more runs, or undefined while it does. */
export async function fullQueue({
  runStore,
  automationId,
  scopeKey,
}: {
  runStore: Pick<RunStore, "countQueuedRuns">;
  automationId: string;
  scopeKey: string | null | undefined;
}): Promise<FullQueue | undefined> {
  if ((await runStore.countQueuedRuns(automationId, scopeKey)) >= QUEUE_LIMIT) {
    return {
      reason: `Skipped: ${QUEUE_LIMIT} runs were already waiting${scopeKey === undefined ? "" : " for the same system or incident"}. ${LATER_ARE_COUNTED}`,
      contextKey: scopeKey,
    };
  }
  if (
    scopeKey !== undefined &&
    (await runStore.countQueuedRuns(automationId)) >= AUTOMATION_QUEUE_LIMIT
  ) {
    return {
      reason: `Skipped: ${AUTOMATION_QUEUE_LIMIT} runs of this automation were already waiting. ${LATER_ARE_COUNTED}`,
      contextKey: undefined,
    };
  }
  return undefined;
}

/** The {@link DispatchDeps.requestQueueDrain} of a running instance. */
export function createQueueDrainRequester({
  queueManager,
  runStore,
  logger,
}: {
  queueManager: QueueManager;
  runStore: () => Pick<RunStore, "countQueuedRuns">;
  logger: Logger;
}): NonNullable<DispatchDeps["requestQueueDrain"]> {
  return async ({ automationId }) => {
    try {
      if ((await runStore().countQueuedRuns(automationId)) === 0) return;
      await queueManager
        .getQueue<QueueDrainJob>(QUEUE_DRAIN_QUEUE_NAME)
        .enqueue({ data: { automationId } });
    } catch (error) {
      logger.warn(
        `Could not schedule the next waiting run of automation ${automationId}, the periodic check starts it: ${extractErrorMessage(error)}`,
      );
    }
  };
}

/**
 * Start every waiting run of an automation that may start now, and execute
 * them. A turned-off automation's waiting runs are canceled instead.
 */
export async function drainRunQueue({
  deps,
  automationStore,
  automationId,
}: {
  deps: DispatchDeps;
  automationStore: Pick<AutomationStore, "getById">;
  automationId: string;
}): Promise<void> {
  const automation = await loadAutomation({ automationStore, automationId });
  // Deleted: its runs are gone with it.
  if (!automation) return;
  if (automation.status !== "enabled") {
    await deps.runStore.cancelQueuedRuns({
      automationId,
      reason: AUTOMATION_TURNED_OFF_REASON,
    });
    return;
  }
  const { definition } = automation;
  // Waiting runs outlive a change of mode: they start as the new mode allows.
  const limit = definition.mode === "parallel" ? definition.max_runs : 1;
  const buckets =
    definition.concurrency_scope === "context_key"
      ? await deps.runStore.listQueuedContextKeys(automationId)
      : [undefined];

  const executions: Array<() => Promise<void>> = [];
  const claimBucket = async (scopeKey: string | null | undefined) => {
    const [active, waiting] = await Promise.all([
      deps.runStore.countActiveRuns(automationId, scopeKey),
      deps.runStore.countQueuedRuns(automationId, scopeKey),
    ]);
    for (let running = active - waiting; running < limit; running++) {
      const run = await deps.runStore.nextQueuedRun({
        automationId,
        contextKey: scopeKey,
      });
      if (!run) return;
      const claimed = await claimQueuedRun(deps, { automation, run });
      // Canceled between the read and the claim: the next one takes its turn.
      if (claimed) executions.push(claimed.execute);
      else running--;
    }
  };
  await forEachSettled({
    items: buckets,
    run: async (scopeKey) => {
      const claim = () => claimBucket(scopeKey);
      await (deps.withConcurrencyLock
        ? deps.withConcurrencyLock(
            concurrencyLockKey({ automationId, scopeKey }),
            claim,
          )
        : claim());
    },
  }).finally(() =>
    // Whatever was claimed runs, also when another bucket failed.
    forEachSettled({
      items: executions,
      run: async (execute) => {
        try {
          await execute();
        } catch (error) {
          deps.logger.warn(
            `A waiting run of automation ${automationId} was interrupted and will be continued: ${extractErrorMessage(error)}`,
          );
        }
      },
    }),
  );
}

export function createQueueDrainWorker({
  deps,
  automationStore,
}: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
}): WorkerDefinition<QueueDrainJob> {
  return {
    ...queuedRunStartWorker,
    payload: z.object({ automationId: z.string() }),
    handler: async ({ data }) => {
      await drainRunQueue({ deps, automationStore, automationId: data.automationId });
    },
  };
}

/**
 * Turning an automation off cancels what waits, whoever did it (the editor,
 * GitOps, an assistant). {@link drainRunQueue} is the backstop.
 */
export function withQueuedRunCleanup({
  store,
  runStore,
}: {
  store: AutomationStore;
  runStore: Pick<RunStore, "cancelQueuedRuns">;
}): AutomationStore {
  const settle = async (automation: { id: string; status: string }) => {
    if (automation.status !== "disabled") return;
    await runStore.cancelQueuedRuns({
      automationId: automation.id,
      reason: AUTOMATION_TURNED_OFF_REASON,
    });
  };
  return {
    ...store,
    update: async (input, options) => {
      const automation = await store.update(input, options);
      await settle(automation);
      return automation;
    },
    toggle: async (id, enabled, options) => {
      const automation = await store.toggle(id, enabled, options);
      await settle(automation);
      return automation;
    },
  };
}
