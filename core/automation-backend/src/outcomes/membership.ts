/**
 * Target membership changes: re-evaluate `first` / `all` outcome triggers when
 * the systems a target selects change (a system joins or leaves a group, an
 * environment link changes, a team's grants change), so a latch never stays
 * stale until the next member state change.
 *
 * Contract (see `TargetMembershipChangedSchema` in automation-common): the
 * plugin that provides a target dimension calls `membershipChanged(change)` on
 * `automationTargetProviderExtensionPoint` after the write commits. The call
 * emits the internal {@link TARGET_MEMBERSHIP_CHANGED_HOOK}; one pod claims it
 * (work-queue) and runs {@link handleTargetMembershipChanged}, which settles
 * every enabled aggregate outcome trigger through the normal dispatch path
 * (gate -> filter -> window -> dwell -> conditions -> concurrency).
 *
 * Every aggregate trigger is re-evaluated, not only the ones naming a changed
 * id: a group change can move a system in or out of a target through a team
 * or an environment as well. The latch makes the re-evaluation idempotent.
 *
 * Waiting runs too: a `wait_until` on an OUTCOME condition is indexed under
 * the kind-level wildcard of the outcome's entity kind (`wake-refs.ts`), which
 * an entity change wakes but a pure membership change does not (it changes
 * no entity). {@link wakeOutcomeWaits} enqueues one Stage-2 `wake` job per
 * such wait, so the condition re-resolves its target and re-reads the
 * durable state (`reEnrichWaitScope`) like after an entity change.
 */
import {
  SYSTEM_ACTOR,
  defineHook,
} from "@checkstack/common";
import {
  TargetMembershipChangedSchema,
  type TargetMembershipChanged,
  pluginMetadata,
} from "@checkstack/automation-common";

import type { DispatchJob } from "@checkstack/automation-common";
import type { AutomationStore } from "../automation-store";
import { DISPATCH_QUEUE_NAME } from "../dispatch/stage2-dispatch";
import { forEachSettled } from "../dispatch/for-each-settled";
import { startRunsForAutomationEvent } from "../dispatch/trigger-subscriber";
import type { DispatchDeps } from "../dispatch/types";

/** Internal, work-queue hook carrying a membership change. */
export const TARGET_MEMBERSHIP_CHANGED_HOOK = defineHook({
  plugin: pluginMetadata,
  id: "target.membership-changed",
  legacyIds: ["automation.target.membershipChanged"],
  internal: true,
  version: 1,
  description:
    "Internal: the systems a target dimension selects changed (work-queue, once per cluster).",
  payload: TargetMembershipChangedSchema,
});

/** Worker group that claims each membership change exactly once. */
export const TARGET_MEMBERSHIP_WORKER_GROUP = "automation-target-membership";

/**
 * Buffers membership changes reported before `emitHook` exists (before
 * `afterPluginsReady`) and forwards them once wired.
 */
export function createMembershipChangeEmitter(): {
  notify: (change: TargetMembershipChanged) => Promise<void>;
  wire: (emit: (change: TargetMembershipChanged) => Promise<void>) => Promise<void>;
} {
  let emit: ((change: TargetMembershipChanged) => Promise<void>) | undefined;
  const pending: TargetMembershipChanged[] = [];
  return {
    notify: async (change) => {
      const parsed = TargetMembershipChangedSchema.parse(change);
      if (emit) await emit(parsed);
      else pending.push(parsed);
    },
    wire: async (fn) => {
      emit = fn;
      for (const change of pending.splice(0)) await fn(change);
    },
  };
}

/**
 * Settle every enabled `first` / `all` outcome trigger after a membership
 * change. Returns how many triggers were evaluated. Throws at the end when one
 * could not be, so the change is delivered again.
 */
export async function handleTargetMembershipChanged({
  deps,
  automationStore,
  change,
  conditionEntityKinds,
  deliveryId,
}: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  change: TargetMembershipChanged;
  /**
   * Entity kinds of the outcomes usable as CONDITIONS: waits indexed under
   * their wildcard are woken (see {@link wakeOutcomeWaits}).
   */
  conditionEntityKinds?: ReadonlyArray<string>;
  /** Identifies the change across redeliveries. */
  deliveryId?: string;
}): Promise<number> {
  const outcomes = deps.outcomes;
  if (!outcomes) return 0;
  let evaluated = 0;
  const wake = async () => {
    await wakeOutcomeWaits({
      deps,
      change,
      conditionEntityKinds: conditionEntityKinds ?? [],
    });
  };
  const settle = async () => {
    const enabled = await automationStore.listEnabled();
    const triggers = enabled.flatMap((automation) =>
      [
        ...new Set(
          automation.definition.triggers
            .filter(
              (t) =>
                (t.behavior === "first" || t.behavior === "all") &&
                outcomes.outcomes.getOutcome(t.event) !== undefined,
            )
            .map((t) => t.event),
        ),
      ].map((eventId) => ({ automation, eventId })),
    );
    evaluated = triggers.length;
    await forEachSettled({
      items: triggers,
      run: ({ automation, eventId }) =>
        startRunsForAutomationEvent({
          deps,
          automation,
          eventId,
          triggerPayload: {
            membershipChange: { dimension: change.dimension, ids: change.ids },
          },
          actor: SYSTEM_ACTOR,
          contextKey: null,
          outcomeSource: { kind: "membership", change },
          deliveryId,
        }),
    });
  };
  await forEachSettled({ items: [wake, settle], run: (step) => step() });
  return evaluated;
}

/**
 * Wake every `wait_until` indexed under the wildcard of an outcome entity kind
 * (the refs an outcome condition registers), so it re-evaluates after a
 * membership change. One Stage-2 `wake` job per wait; the job's synthetic
 * change carries no instance (id `*`), so re-enrichment re-reads the whole
 * target. Returns the jobs enqueued.
 */
export async function wakeOutcomeWaits({
  deps,
  change,
  conditionEntityKinds,
}: {
  deps: DispatchDeps;
  change: TargetMembershipChanged;
  /** Entity kinds of the outcomes usable as conditions. */
  conditionEntityKinds: ReadonlyArray<string>;
}): Promise<DispatchJob[]> {
  const kinds = [...new Set(conditionEntityKinds)];
  if (kinds.length === 0) return [];
  const queue = deps.queueManager.getQueue<DispatchJob>(DISPATCH_QUEUE_NAME);
  const occurredAt = change.occurredAt ?? new Date().toISOString();
  const jobs: DispatchJob[] = [];
  const woken = new Set<string>();
  for (const kind of kinds) {
    const ref = `${kind}:*`;
    const waits = await deps.runStore.findWaitLocksByWakeRef(ref);
    for (const lock of waits) {
      if (woken.has(lock.id)) continue;
      woken.add(lock.id);
      const job: DispatchJob = {
        reason: "wake",
        runId: lock.runId,
        waitLockId: lock.id,
        ref,
        changed: {
          kind,
          id: "*",
          prev: null,
          next: null,
          delta: {},
          changedFields: [],
          actor: SYSTEM_ACTOR,
          occurredAt,
        },
      };
      await queue.enqueue({ data: job, options: {
        // One wake per (wait, membership change); a redelivery collapses.
        jobId: `wake:${lock.id}:membership:${change.dimension}:${occurredAt}`,
      } });
      jobs.push(job);
    }
  }
  return jobs;
}
