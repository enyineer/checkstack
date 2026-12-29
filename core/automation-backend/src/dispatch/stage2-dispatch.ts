/**
 * Stage-2 dispatch fan-out (reactive automation engine §7, §13).
 *
 * Stage 1 (the `ENTITY_CHANGED` work-queue router) does only cheap indexed
 * routing and enqueues one Stage-2 job per interested automation / waiting
 * run onto the `automation-dispatch` queue. This consumer runs those jobs:
 * any instance picks one up, so execution load spreads while Stage 1 stays
 * fast.
 *
 * The job is a validated {@link DispatchJob}; the handler routes on `reason`:
 *   - `"trigger"` → start fresh run(s) for the matched automation
 *     (`startRunsForAutomationEvent`, which honors the trigger config gate,
 *     filter, dwell, and concurrency mode).
 *   - `"wake"`    → resume the suspended `wait_until` (`checkWaitUntil`,
 *     which re-enriches scope, re-evaluates, and resumes or fails-on-timeout;
 *     idempotent via the per-run advisory lock).
 *
 * Mirrors the delay / dwell consumer wiring. `consumerGroup:
 * "automation-dispatch-run"`, `maxRetries: 3`.
 */
import type { WorkOutcome, WorkerDefinition } from "@checkstack/backend-api";
import type { Logger } from "@checkstack/common";
import { dispatchRunWorker } from "../jobs";
import {
  DispatchJobSchema,
  type DispatchJob,
  type EntityChanged,
} from "@checkstack/automation-common";

import type { AutomationStore } from "../automation-store";
import type { ChangeDeriverRegistry } from "../entity/change-derivers";
import type { EntityTriggerPayloadResult } from "@checkstack/automation-backend-api";
import { checkWaitUntil } from "./engine";
import {
  resumeTriggerWait,
  startRunsForAutomationEvent,
} from "./trigger-subscriber";
import { isTooLate } from "./staleness";
import type { DispatchDeps, LoadedAutomation } from "./types";

/** Durable Stage-2 queue name (reactive automation engine §13.1). */
export const DISPATCH_QUEUE_NAME = "automation-dispatch";

export interface DispatchQueueConsumerArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  /**
   * The per-kind payload mappers (registered alongside derivers). When the
   * changed kind has a registered `toPayload`, the fresh-run `trigger.payload`
   * matches that kind's domain-named `payloadSchema` (so `trigger.payload.
   * incidentId` / `.systemId` / `.previousStatus` resolve); otherwise the
   * generic change shape is used.
   */
  changeDerivers: ChangeDeriverRegistry;
  logger: Logger;
}

/**
 * Generic fallback payload shape for kinds WITHOUT a registered payload
 * mapper. Exposes the change as the entity id + the new state fields (or a
 * tombstone marker), plus the kind for clarity.
 */
function genericChangedPayload(
  changed: EntityChanged,
): Record<string, unknown> {
  return {
    kind: changed.kind,
    id: changed.id,
    prev: changed.prev,
    next: changed.next,
    delta: changed.delta,
    changedFields: changed.changedFields,
    // Convenience: spread the next state at the top level so existing
    // payload-reading templates (`trigger.payload.status`) keep working
    // when the change is a state update.
    ...(changed.next === null ? {} : changed.next),
  };
}

/**
 * The entity-change payload becomes the trigger payload for a fresh run.
 *
 * Prefers the trigger's own payload builder (`defineEntityTrigger`'s typed
 * `toPayload`, validated against its `payloadSchema`), then the kind's domain
 * payload (outcome triggers), so the runtime `trigger.payload` matches what the
 * trigger declares (`incidentId`, `systemId`, `previousStatus`, …). Falls back
 * to the generic change shape for kinds without either. A change whose payload
 * fails validation yields `{ ok: false, reason }`: the caller logs and skips
 * the firing instead of starting a run on an undeclared payload.
 */
export async function changedToPayload({
  changeDerivers,
  changed,
  triggerId,
}: {
  changeDerivers: ChangeDeriverRegistry;
  changed: EntityChanged;
  /** Qualified id of the trigger being fired. */
  triggerId: string;
}): Promise<EntityTriggerPayloadResult> {
  const built = changeDerivers.payload({ changed, triggerId });
  return built === undefined
    ? { ok: true, payload: genericChangedPayload(changed) }
    : built;
}

/** The log line for a change whose trigger payload could not be built. */
export function payloadDriftMessage({
  triggerId,
  changed,
  reason,
}: {
  triggerId: string;
  changed: EntityChanged;
  reason: string;
}): string {
  return `Skipping trigger ${triggerId} for ${changed.kind} ${changed.id}: ${reason}`;
}

async function loadAutomation(
  automationStore: AutomationStore,
  automationId: string,
): Promise<LoadedAutomation | undefined> {
  const automation = await automationStore.getById(automationId);
  if (!automation) return undefined;
  return {
    id: automation.id,
    name: automation.name,
    status: automation.status,
    definition: automation.definition,
    runAs: automation.runAs ?? null,
  };
}

/**
 * Handle one Stage-2 job. Exported (not just the consumer) so tests can
 * drive it directly without a real queue.
 */
export async function handleDispatchJob(args: {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  changeDerivers: ChangeDeriverRegistry;
  job: DispatchJob;
  /** The queue job's id: the same when the job is delivered again. */
  deliveryId?: string;
}): Promise<WorkOutcome> {
  const { deps, automationStore, changeDerivers, job } = args;
  const changedAt = new Date(job.changed.occurredAt);

  if (job.reason === "trigger") {
    if (isTooLate({ since: changedAt })) return "stale";
    const automation = await loadAutomation(automationStore, job.automationId);
    if (!automation) {
      deps.logger.debug(
        `stage2: automation ${job.automationId} gone; dropping trigger job`,
      );
      return;
    }
    // Only enabled automations dispatch (disabled = paused).
    if (automation.status !== "enabled") return;
    const built = await changedToPayload({
      changeDerivers,
      changed: job.changed,
      triggerId: job.triggerId,
    });
    if (!built.ok) {
      deps.logger.warn(
        payloadDriftMessage({
          triggerId: job.triggerId,
          changed: job.changed,
          reason: built.reason,
        }),
      );
      return;
    }
    await startRunsForAutomationEvent({
      deps,
      automation,
      eventId: job.triggerId,
      triggerPayload: built.payload,
      actor: job.changed.actor,
      contextKey: job.changed.id,
      // Outcome triggers gate on the change itself (prev / next).
      outcomeSource: { kind: "change", changed: job.changed },
      deliveryId: args.deliveryId,
    });
    return;
  }

  // reason === "wake": resume a suspended wait_until, or a wait_for_trigger
  // on an entity-driven trigger event (Stage 1 routes both).
  const lock = await deps.runStore.loadWaitLock(job.waitLockId);
  if (lock?.kind === "trigger") {
    const built = await changedToPayload({
      changeDerivers,
      changed: job.changed,
      triggerId: lock.eventId,
    });
    if (!built.ok) {
      deps.logger.warn(
        payloadDriftMessage({
          triggerId: lock.eventId,
          changed: job.changed,
          reason: built.reason,
        }),
      );
      return;
    }
    await resumeTriggerWait({
      deps,
      automationStore,
      lock,
      qualifiedEventId: lock.eventId,
      triggerPayload: built.payload,
      actor: job.changed.actor,
      contextKey: lock.contextKey,
      occurredAt: changedAt,
      changed: job.changed,
    });
    return;
  }
  if (!lock || lock.kind !== "until") {
    deps.logger.debug(
      `stage2: wait lock ${job.waitLockId} gone (resumed / canceled); dropping wake job`,
    );
    return;
  }
  const run = await deps.runStore.loadRun(job.runId);
  if (!run) {
    await deps.runStore.deleteWaitLock(job.waitLockId);
    return;
  }
  const automation = await loadAutomation(automationStore, run.automationId);
  if (!automation) {
    await deps.runStore.deleteWaitLock(job.waitLockId);
    await deps.runStore.updateRunStatus(
      job.runId,
      "failed",
      "automation deleted while run was suspended on wait_until",
    );
    await deps.runStateStore.clear(job.runId);
    return;
  }
  // checkWaitUntil re-enriches scope (with every ref the wait depends on +
  // the changed ref), re-evaluates the full condition, and resumes (or
  // applies timeout). Idempotent: it deletes the lock before resuming and
  // resumeRun takes the per-run advisory lock.
  await checkWaitUntil(deps, {
    runId: job.runId,
    waitLockId: job.waitLockId,
    automation,
    changedRef: job.ref,
    changedAt,
  });
}

export function createDispatchQueueWorker(
  args: DispatchQueueConsumerArgs,
): WorkerDefinition<DispatchJob> {
  return {
    ...dispatchRunWorker,
    // The framework parses every job with this before the handler runs; a
    // malformed job is logged and moved to failed without retry.
    payload: DispatchJobSchema,
    handler: async ({ data: job, job: { id: deliveryId } }) => {
      return await handleDispatchJob({
        deps: args.deps,
        automationStore: args.automationStore,
        changeDerivers: args.changeDerivers,
        job,
        deliveryId,
      });
    },
  };
}
