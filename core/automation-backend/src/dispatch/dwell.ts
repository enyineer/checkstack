/**
 * Trigger `for:` dwell — "fire only if the matched state still holds
 * after Y" (Home Assistant's `for:`, but restart-safe).
 *
 * A dwell arms BEFORE any run exists, so it lives in its own pre-run
 * `automation_dwell_timers` table (not the run-scoped wait locks). The
 * row is the source of truth; an `automation-dwell` queue job (carrying
 * the matching `startDelay`) is the wake signal, and the stalled sweeper
 * catches expired rows whose job was lost. Cancellation is DB-side: a
 * deleted row makes the queue job no-op when it pops (constraint 2).
 *
 * On expiry the dwell RE-CONFIRMS that what armed it is still true before
 * starting the run. An entity-driven trigger says itself what that means
 * (`stillHolds`, read from the entity's durable state); any other compares the
 * system's health status with the one it was in when armed (via the Phase 13
 * health-state provider). A recovery within the dwell window therefore
 * cancels the pending fire even if no explicit inverse event arrived.
 */
import { isTooLate } from "./staleness";
import type { WorkOutcome } from "@checkstack/backend-api";
import { migrateTriggerPayload } from "./trigger-payload-version";
import {
  extractErrorMessage,
  type Actor,
  toRecord,
} from "@checkstack/common";
import {
  durationToMs,
  type Duration,
  type EntityChanged,
  type Trigger,
} from "@checkstack/automation-common";

import type { AutomationStore } from "../automation-store";
import type { DispatchDeps, LoadedAutomation, LoadedDwell } from "./types";
import { resolveRunAsAccount, type RunAsAccount } from "./run-as";
import { loadAutomation } from "./load-automation";
import { parseActorSnapshot } from "./snapshots";
import { renderSeconds } from "./render";
import { buildInitialScope } from "./scope";
import { OUTCOME_ARMED_STATUS, reconfirmOutcomeDwell } from "./outcome-gate";

/** Queue carrying dwell wake-up jobs. */
export const DWELL_QUEUE_NAME = "automation-dwell";

/** Payload of a dwell wake-up job. The row is loaded fresh on firing. */
export interface DwellFireJob {
  dwellId: string;
}

export interface ArmDwellArgs {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerId: string;
  eventId: string;
  contextKey: string | null;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  /**
   * Status to store instead of resolving the system's health status. Outcome
   * triggers pass `OUTCOME_ARMED_STATUS` so expiry re-confirms the outcome.
   */
  armedStatus?: string;
  /** The entity change that fired the trigger, when there is one. */
  changed?: EntityChanged;
}

/**
 * Arm a dwell for a `for:`-configured trigger. Snapshots the
 * system's current status so expiry can re-confirm it, inserts the dwell
 * row, and enqueues the wake job. Does NOT start a run. Returns why nothing can
 * be armed: the duration does not evaluate.
 */
export async function armDwell(
  args: ArmDwellArgs,
): Promise<{ problem?: string }> {
  const { deps, automation, trigger, triggerId, eventId, contextKey } = args;
  if (!trigger.for) return {};

  const forMs = forDurationMs(args);
  if (typeof forMs === "string") return { problem: forMs };

  const registered = deps.registries.triggers.getTrigger(eventId);
  const { changed } = args;
  // The trigger fired because this started to be true. A dwell from before that
  // measured an earlier period, which has ended.
  const startedNow =
    changed?.prev &&
    registered?.stillHolds?.({
      state: changed.prev,
      payload: args.triggerPayload,
    }) === false;

  // Snapshot the status so the expiry re-confirm has something to
  // gate on. Best-effort: a missing client / unresolvable system leaves
  // armedStatus null and re-confirm proceeds without a status gate. A trigger
  // with `stillHolds` does not need it; an instance of an older release does.
  const armedStatus =
    args.armedStatus ??
    (registered?.stillHolds
      ? statusOf(changed?.next)
      : await resolveArmedStatus({ deps, contextKey }));

  const fireAt = new Date(Date.now() + forMs);
  const { id: dwellId, created } = await deps.dwellStore.arm({
    automationId: automation.id,
    triggerId,
    eventId,
    contextKey,
    armedStatus,
    payloadSnapshot: args.triggerPayload,
    payloadVersion: registered?.payloadVersion ?? 1,
    actorSnapshot: toRecord(args.actor),
    fireAt,
    restartBefore: startedNow ? new Date(changed.occurredAt) : undefined,
  });

  // Continuation: a dwell is already armed for this key. Its original
  // deadline + queue job stand, so the `for:` window measures "since
  // first arm" (HA semantics). Re-arming MUST NOT push `fireAt`, or a
  // continuously re-firing trigger (e.g. level-triggered numeric_state)
  // would never elapse.
  if (created) {
    const queue = deps.queueManager.getQueue<DwellFireJob>(DWELL_QUEUE_NAME);
    await queue.enqueue(
      { data: { dwellId }, options: {
        startDelay: Math.ceil(forMs / 1000),
        jobId: dwellId,
      } },
    );

    deps.logger.debug(
      `Armed dwell ${dwellId} for ${automation.id}/${triggerId} (fires in ${Math.round(forMs / 1000)}s, armedStatus=${armedStatus ?? "none"})`,
    );
  } else {
    deps.logger.debug(
      `Dwell for ${automation.id}/${triggerId} already armed; preserving original deadline`,
    );
  }

  // The event may be handled after what it reported ended again; the event that
  // ended it then found no dwell to cancel.
  const dwell = registered?.stillHolds && (await deps.dwellStore.load(dwellId));
  if (dwell && (await stateHolds({ deps, dwell })) === false) {
    await deps.dwellStore.delete(dwell.id);
    deps.logger.debug(`Dwell ${dwell.id} not needed: its state ended already`);
  }
  return {};
}

/** The trigger's `for:` in milliseconds, or why it is none. */
function forDurationMs({
  deps,
  trigger,
  triggerId,
  eventId,
  triggerPayload,
  actor,
}: ArmDwellArgs): number | string {
  try {
    const forMs = durationToMs(trigger.for as Duration, (template) =>
      renderSeconds({
        template,
        context: buildInitialScope({
          triggerId,
          triggerEventId: eventId,
          payload: triggerPayload,
          actor,
          startedAt: new Date(),
        }),
        filters: deps.filters,
      }),
    );
    if (forMs !== null && forMs > 0) return forMs;
    return "The duration of the trigger is not a number of seconds above 0.";
  } catch (error) {
    return `The duration of the trigger could not be evaluated: ${extractErrorMessage(error)}`;
  }
}

function statusOf(
  state: Record<string, unknown> | null | undefined,
): string | null {
  return typeof state?.status === "string" ? state.status : null;
}

async function resolveArmedStatus(args: {
  deps: DispatchDeps;
  contextKey: string | null;
}): Promise<string | null> {
  const { deps, contextKey } = args;
  if (!deps.healthStateProvider || !contextKey) return null;
  try {
    const state = await deps.healthStateProvider.getHealthState({
      systemId: contextKey,
    });
    return state.status;
  } catch (error) {
    deps.logger.warn(
      `Dwell arm: failed to resolve status for ${contextKey}; arming without a status gate: ${extractErrorMessage(error)}`,
    );
    return null;
  }
}

/**
 * Callback that starts a run for a fired dwell, honoring the
 * automation's concurrency mode + pre-run conditions. Supplied by the
 * trigger subscriber so the dwell module stays free of the concurrency /
 * condition machinery.
 */
export type StartRunFromDwell = (args: {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerId: string;
  eventId: string;
  contextKey: string | null;
  triggerPayload: Record<string, unknown>;
  actor: Actor;
  /** The delivery or dwell the run is for, so a retry starts it only once. */
  dispatchKey?: string;
  /** The dwell that fires; it ends when the run is created. */
  dwellId?: string;
  /** The automation's service account, looked up for this event. */
  runAs: RunAsAccount;
  /** The caller just checked that the account may read the event. */
  admitted?: boolean;
}) => Promise<void>;

export interface FireDwellArgs {
  deps: DispatchDeps;
  automationStore: AutomationStore;
  dwell: LoadedDwell;
  startRun: StartRunFromDwell;
}

/**
 * Fire an expired dwell: re-confirm that what armed it still holds, then (if it
 * does) start the run. The dwell row stays until the run exists: `createRun`
 * deletes it in the transaction that inserts the run, so a concurrent sweeper /
 * consumer can't double-fire, and a failure on the way leaves the dwell to be
 * tried again.
 */
export async function fireDwell(args: FireDwellArgs): Promise<WorkOutcome> {
  const { deps, dwell } = args;
  let outcome: WorkOutcome;
  try {
    outcome = await fireOrDrop(args);
  } catch (error) {
    // A dwell long overdue is not tried forever.
    if (isTooLate({ since: dwell.fireAt })) await deps.dwellStore.delete(dwell.id);
    throw error;
  }
  // Decided: it fired, or there is nothing to fire.
  await deps.dwellStore.delete(dwell.id);
  return outcome;
}

async function fireOrDrop({
  deps,
  automationStore,
  dwell,
  startRun,
}: FireDwellArgs): Promise<WorkOutcome> {
  const automation = await loadAutomation({
    automationStore,
    automationId: dwell.automationId,
  });
  if (!automation || automation.status !== "enabled") {
    deps.logger.debug(
      `Dwell ${dwell.id} fired but automation ${dwell.automationId} is gone/disabled; dropping`,
    );
    return;
  }
  const trigger = automation.definition.triggers.find((t) => {
    const tid = t.id ?? deriveTriggerId(t.event);
    return tid === dwell.triggerId && t.event === dwell.eventId;
  });
  if (!trigger) {
    deps.logger.debug(
      `Dwell ${dwell.id} fired but trigger ${dwell.triggerId} no longer exists on the automation; dropping`,
    );
    return;
  }
  const runAs = await resolveRunAsAccount({ deps, runAs: automation.runAs });

  // Outcome triggers re-confirm through the outcome (re-read the instance /
  // re-evaluate the aggregate) instead of the entity or the health status.
  if (dwell.armedStatus === OUTCOME_ARMED_STATUS) {
    if (!(await reconfirmOutcome({ deps, dwell, automation, trigger }))) return;
  } else {
    const holds = await stateHolds({ deps, dwell });
    if (holds === false) {
      deps.logger.debug(
        `Dwell ${dwell.id} re-confirm failed (armed in "${dwell.armedStatus}"); not firing`,
      );
      return;
    }
    // A dwell that fires days late (no instance ran) is still right when what
    // it waited on is true NOW: "down for 5 minutes" of a system that is down is
    // current news. Firing when that cannot be told is meant for a short outage
    // of the source, not for an old dwell.
    if (holds === undefined && isTooLate({ since: dwell.fireAt })) {
      deps.logger.info(
        `Dwell ${dwell.id} of automation ${dwell.automationId} was due at ${dwell.fireAt.toISOString()} and what it waited on cannot be checked anymore; not firing`,
      );
      return "stale";
    }
  }

  await startRun({
    deps,
    automation,
    trigger,
    triggerId: dwell.triggerId,
    eventId: dwell.eventId,
    contextKey: dwell.contextKey,
    runAs,
    dispatchKey: `dwell:${dwell.id}`,
    dwellId: dwell.id,
    triggerPayload: await payloadOf({ deps, dwell }),
    // Parse the stored actor on load — a drifted/hand-edited snapshot
    // degrades to the system actor (logged) instead of flowing through as
    // an untyped value.
    actor: parseActorSnapshot({
      value: dwell.actorSnapshot,
      logger: deps.logger,
      context: `Dwell ${dwell.id}`,
    }),
  });
}

function payloadOf({
  deps,
  dwell,
}: {
  deps: DispatchDeps;
  dwell: LoadedDwell;
}): Promise<Record<string, unknown>> {
  return migrateTriggerPayload({
    triggers: deps.registries.triggers,
    eventId: dwell.eventId,
    payload: dwell.payloadSnapshot,
    storedVersion: dwell.payloadVersion,
  });
}

/**
 * Whether what armed a (not outcome) dwell is true now. Undefined when that
 * cannot be told: there is nothing to compare, or the source cannot be read - an
 * outage of it at expiry should not silently drop a legitimate alert, and the
 * pre-run conditions still apply.
 */
export async function stateHolds({
  deps,
  dwell,
}: {
  deps: DispatchDeps;
  dwell: LoadedDwell;
}): Promise<boolean | undefined> {
  const { contextKey, armedStatus } = dwell;
  if (contextKey === null) return undefined;
  const registered = deps.registries.triggers.getTrigger(dwell.eventId);
  try {
    if (registered?.stillHolds) {
      const read =
        registered.entityKind && deps.entityResolverFor?.(registered.entityKind);
      if (!read) return undefined;
      const states = await read([contextKey]);
      const state = states[contextKey];
      return state
        ? registered.stillHolds({ state, payload: await payloadOf({ deps, dwell }) })
        : false;
    }
    if (armedStatus === null || !deps.healthStateProvider) return undefined;
    const { status } = await deps.healthStateProvider.getHealthState({
      systemId: contextKey,
    });
    return status === armedStatus;
  } catch (error) {
    deps.logger.warn(
      `Dwell ${dwell.id}: could not check its state: ${extractErrorMessage(error)}`,
    );
    return undefined;
  }
}

/**
 * Cancel the dwells whose state an entity change ended, for the triggers that
 * say when that is. A dwell armed after the change is about a later period.
 */
export async function cancelEndedDwells({
  deps,
  changed,
}: {
  deps: DispatchDeps;
  changed: EntityChanged;
}): Promise<void> {
  const changedAt = new Date(changed.occurredAt);
  for (const dwell of await deps.dwellStore.findByContextKey(changed.id)) {
    const registered = deps.registries.triggers.getTrigger(dwell.eventId);
    if (registered?.entityKind !== changed.kind || !registered.stillHolds) continue;
    if (dwell.createdAt >= changedAt) continue;
    const holds =
      changed.next !== null &&
      registered.stillHolds({
        state: changed.next,
        payload: await payloadOf({ deps, dwell }),
      });
    if (holds) continue;
    await deps.dwellStore.delete(dwell.id);
    deps.logger.debug(
      `Canceled dwell ${dwell.id} (${dwell.automationId}/${dwell.triggerId}): its state ended`,
    );
  }
}

async function reconfirmOutcome(args: {
  deps: DispatchDeps;
  dwell: LoadedDwell;
  automation: LoadedAutomation;
  trigger: Trigger;
}): Promise<boolean> {
  const { deps, dwell } = args;
  try {
    const result = await reconfirmOutcomeDwell({
      deps,
      automation: args.automation,
      trigger: args.trigger,
      contextKey: dwell.contextKey,
    });
    if (!result.holds) {
      deps.logger.debug(
        `Dwell ${dwell.id} outcome re-confirm failed (${result.reason}); not firing`,
      );
    }
    return result.holds;
  } catch (error) {
    // Same posture as the health re-confirm: an outage at expiry should not
    // silently drop a legitimate alert. Membership + readability were
    // checked when the dwell armed; downstream conditions still apply.
    deps.logger.warn(
      `Dwell ${dwell.id} outcome re-confirm errored; proceeding (fail-open): ${extractErrorMessage(error)}`,
    );
    // ... but not for one that is days late, see `fireOrDrop`.
    return !isTooLate({ since: dwell.fireAt });
  }
}

/** Mirror of the dispatcher's id derivation (kept local to avoid a cycle). */
function deriveTriggerId(event: string): string {
  return event.replaceAll(/[^a-z0-9]+/gi, "_").toLowerCase();
}
