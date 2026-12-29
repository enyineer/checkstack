import type { AfterPluginsReadyContext } from "@checkstack/backend-api";
/**
 * Stage-1 routing (reactive automation engine §7, §13).
 *
 * Subscribes to the internal `ENTITY_CHANGED` hook in work-queue mode
 * (`workerGroup: "automation-entity-route"`) so exactly ONE instance claims
 * each change. The claimer does only cheap, indexed routing:
 *
 *   (a) Waiting runs — wake-index intersection lookup (§8.2): every
 *       `kind:"until"` wait lock whose dependency set includes the changed
 *       `${kind}:${id}` ref (or the kind-level wildcard). One Stage-2 `wake`
 *       job is enqueued per matching lock.
 *   (b) Fresh-run triggers — the change is run through the per-kind
 *       trigger-event deriver registry (§ change-derivers) to get the
 *       qualified trigger event id(s); each id is fanned out to the enabled
 *       automations referencing it (`findEnabledByTriggerEvent`). One
 *       Stage-2 `trigger` job is enqueued per (automation, event) match.
 *
 * Stage 1 never executes a run — it only enqueues Stage-2 jobs onto the
 * `automation-dispatch` queue, keeping the claim fast.
 */
import type { Logger } from "@checkstack/common";
import {
  EntityChangedSchema,
  type DispatchJob,
  type EntityChanged,
} from "@checkstack/automation-common";

import type { AutomationStore } from "../automation-store";
import type { ChangeDeriverRegistry } from "../entity/change-derivers";
import { ENTITY_CHANGED_HOOK } from "../entity/hook";
import {
  changedToPayload,
  DISPATCH_QUEUE_NAME,
  payloadDriftMessage,
} from "./stage2-dispatch";
import { cancelEndedDwells } from "./dwell";
import { isTooLate } from "./staleness";
import type { DispatchDeps } from "./types";

/** Worker group for the Stage-1 claim (reactive automation engine §13.1). */
export const ENTITY_ROUTE_WORKER_GROUP = "automation-entity-route";

/** Type of `onHook` injected in afterPluginsReady (mirrors backend-api). */
export type OnHookFn = AfterPluginsReadyContext["onHook"];

export interface Stage1RouterArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  changeDerivers: ChangeDeriverRegistry;
  onHook: OnHookFn;
  logger: Logger;
}

export interface Stage1Router {
  dispose: () => Promise<void>;
}

/**
 * Route one validated entity change to Stage-2 jobs. Exported so tests can
 * drive routing directly (without a real hook bus); returns the jobs it
 * enqueued for assertion.
 */
export async function routeEntityChange(args: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  changeDerivers: ChangeDeriverRegistry;
  changed: EntityChanged;
}): Promise<DispatchJob[]> {
  const { deps, automationStore, changeDerivers, changed } = args;
  const ref = `${changed.kind}:${changed.id}`;
  const queue = deps.queueManager.getQueue<DispatchJob>(DISPATCH_QUEUE_NAME);
  const enqueued: DispatchJob[] = [];

  // (a) Waiting runs depending on this ref (or the kind wildcard).
  const waits = await deps.runStore.findWaitLocksByWakeRef(ref);
  for (const lock of waits) {
    const job: DispatchJob = {
      reason: "wake",
      runId: lock.runId,
      waitLockId: lock.id,
      ref,
      changed,
    };
    await queue.enqueue({ data: job, options: {
      // One wake per (lock, change). Two changes of one ref are two wakes: the
      // first may have read the state before the second was written.
      jobId: `wake:${lock.id}:${ref}:${changed.changeId ?? changed.occurredAt}`,
    } });
    enqueued.push(job);
  }

  await cancelEndedDwells({ deps, changed });

  const eventIds = changeDerivers.derive(changed);

  // (b) Runs suspended on `wait_for_trigger` for an event this change
  // fires. Entity-driven triggers have no hook, so `handleTriggerFiring`
  // never sees them: without this a wait on e.g. `maintenance.updated`
  // would only ever end by its timeout. Matched like the hook path: the
  // event id plus the context key the trigger derives from its payload.
  // Outcome events are excluded: their derived id only says "this kind
  // changed", the edge is decided per automation in the outcome gate.
  for (const eventId of eventIds) {
    const registered = deps.registries.triggers.getTrigger(eventId);
    if (!registered || registered.outcome) continue;
    const built = await changedToPayload({
      changeDerivers,
      changed,
      triggerId: eventId,
    });
    if (!built.ok) {
      deps.logger.warn(
        payloadDriftMessage({ triggerId: eventId, changed, reason: built.reason }),
      );
      continue;
    }
    const contextKey = (await registered.contextKey?.({ payload: built.payload })) ?? null;
    const locks = await deps.runStore.findWaitLocksFor(eventId, contextKey);
    for (const lock of locks) {
      if (lock.kind !== "trigger") continue;
      const job: DispatchJob = {
        reason: "wake",
        runId: lock.runId,
        waitLockId: lock.id,
        ref,
        changed,
      };
      await queue.enqueue({ data: job, options: {
        // One resume per (lock, change).
        jobId: `wake:${lock.id}:${ref}:${changed.changeId ?? changed.occurredAt}`,
      } });
      enqueued.push(job);
    }
  }

  // (c) Fresh-run triggers — derive the qualified trigger event id(s).
  //
  // Load the enabled automations ONCE (a single SELECT) and match every
  // derived event id against them in memory, instead of issuing one
  // full-table scan of `automations` per derived event id — an N-scans-per-
  // change N+1 that made Stage-1 routing a top ongoing DB consumer. Matching
  // in memory preserves the exact fan-out order (outer loop over `eventIds`,
  // inner loop over automations in DB row order, identical to before). Skipped
  // entirely when nothing derived, so a change that routes no fresh runs still
  // issues zero automation queries (the Phase-5 production default).
  if (eventIds.length > 0 && !isTooLate({ since: new Date(changed.occurredAt) })) {
    const enabled = await automationStore.listEnabled();
    for (const eventId of eventIds) {
      const automations = enabled.filter((a) =>
        a.definition.triggers.some((t) => t.event === eventId),
      );
      for (const automation of automations) {
        const job: DispatchJob = {
          reason: "trigger",
          automationId: automation.id,
          triggerId: eventId,
          ref,
          changed,
        };
        await queue.enqueue({ data: job, options: {
          // Dedup REDELIVERIES of one change (stable `changeId`) but distinguish
          // two DISTINCT changes to the same entity — even within one
          // millisecond, where `occurredAt` collides (§13.2). Fall back to
          // `occurredAt` only for legacy payloads emitted before `changeId`.
          jobId: `trigger:${automation.id}:${eventId}:${ref}:${changed.changeId ?? changed.occurredAt}`,
        } });
        enqueued.push(job);
      }
    }
  }

  if (enqueued.length > 0) {
    deps.logger.debug(
      `stage1: routed ${ref} → ${enqueued.length} dispatch job(s) (${enqueued.filter((job) => job.reason === "wake").length} wake, ${enqueued.filter((job) => job.reason === "trigger").length} trigger)`,
    );
  }
  return enqueued;
}

export async function startStage1Router(
  args: Stage1RouterArgs,
): Promise<Stage1Router> {
  const unsub = args.onHook({
    hook: ENTITY_CHANGED_HOOK,
    listener: async (payload) => {
      const parsed = EntityChangedSchema.safeParse(payload);
      if (!parsed.success) {
        args.logger.warn(
          `stage1: dropping malformed ENTITY_CHANGED payload: ${parsed.error.message}`,
        );
        return;
      }
      await routeEntityChange({
        deps: args.deps,
        automationStore: args.automationStore,
        changeDerivers: args.changeDerivers,
        changed: parsed.data,
      });
      return isTooLate({ since: new Date(parsed.data.occurredAt) })
        ? "stale"
        : undefined;
    },
    options: { mode: "work-queue", workerGroup: ENTITY_ROUTE_WORKER_GROUP,
      // A late change starts nothing, but ends the runs that waited for it.
      staleAfterSeconds: "never" },
  });

  return {
    dispose: async () => {
      await unsub();
    },
  };
}
