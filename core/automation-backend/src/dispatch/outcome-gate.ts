/**
 * The outcome-trigger gate (each / first / all semantics, documented in
 * developer-guide/backend/automations/extending.md). Replaces `evaluateConfig` for outcome triggers at
 * the top of `maybeStartRun`:
 *
 *   anchor -> membership (environment scope, exclude, run-as readability)
 *     -> edge (`!holds(prev) && holds(next)` or `matches`)
 *     -> behavior (`each` passes; `first` / `all` through the durable latch).
 *
 * Membership and readability are resolved through the target providers on
 * every call (nothing cached across jobs), and aggregates through the entity
 * kind's durable `read`, so every pod reaches the same verdict. A gate that
 * cannot decide (no target, a broken provider, no run-as, too many instances)
 * fails CLOSED with a reason.
 */
import { createHash } from "node:crypto";
import { countLabel, extractErrorMessage } from "@checkstack/common";
import {
  isSubjectTarget,
  type EntityChanged,
  type Target,
  type TargetDimension,
  type TargetMembershipChanged,
  type Trigger,
} from "@checkstack/automation-common";

/** Why a change does not count for an account that may not read it. */
const UNREADABLE_CHANGE_SKIP =
  "The automation's run-as service account may not read what the change is about.";

/** Why a trigger whose target is "This run's system" never fires (save-time validation rejects it). */
const TRIGGER_SUBJECT_TARGET_SKIP =
  "A trigger cannot target this run's system: the trigger decides what the run is about. Pick systems, groups, environments or teams.";

import { stableStringify } from "../entity/stable-stringify";
import type { OutcomeEntityState, RegisteredOutcome, StateOutcomeSpec, TargetReader } from "@checkstack/automation-backend-api";
import {
  matchTargetMembership,
  resolveTarget,
} from "../outcomes/target-resolver";
import { settleLatch } from "./latch-store";
import type { EntityKindResolver } from "./state-scope";
import type {
  DispatchDeps,
  LoadedAutomation,
  OutcomeDispatchDeps,
} from "./types";

/** Most resolved instances `first` / `all` evaluate; more fails closed. */
export const OUTCOME_AGGREGATE_INSTANCE_CAP = 500;

/** Instances read through the entity `read` per batch. */
const READ_CHUNK = 200;

/** `armedStatus` of a dwell armed by an outcome trigger. */
export const OUTCOME_ARMED_STATUS = "outcome";

/** Context key of a `first` / `all` run (and its dwell): the whole target. */
export const OUTCOME_TARGET_CONTEXT_KEY = "target";

/** What fired (or would re-evaluate) an outcome trigger. */
export type OutcomeSource =
  | { kind: "change"; changed: EntityChanged }
  | { kind: "membership"; change: TargetMembershipChanged };

export type OutcomeGateResult =
  | {
      fire: true;
      payload: Record<string, unknown>;
      contextKey: string;
      reason: string;
    }
  | {
      fire: false;
      reason: string;
      /**
       * Set on a falling edge (the outcome stopped holding for the member /
       * the aggregate is no longer met): a pending `for:` dwell on this key
       * must be cancelled.
       */
      cancelDwellContextKey?: string;
    };

const skip = (reason: string): OutcomeGateResult => ({ fire: false, reason });

/**
 * Stable hash of what a latch depends on. A latch from an earlier version of
 * the trigger (another target / behavior / config) is stale.
 */
export function outcomeTriggerFingerprint(trigger: Trigger): string {
  return createHash("sha256")
    .update(
      stableStringify({
        event: trigger.event,
        target: trigger.target ?? null,
        behavior: trigger.behavior ?? "each",
        config: trigger.config ?? null,
      }),
    )
    .digest("hex")
    .slice(0, 32);
}

/** The outcome's parameters from the trigger's stored `config`. */
export async function parseOutcomeParams(
  outcome: RegisteredOutcome,
  config: unknown,
): Promise<unknown> {
  if (!outcome.params) return config ?? {};
  return outcome.params.parseStoredAssumingV1({ rawData: config ?? {} });
}

function holdsSafely(
  outcome: StateOutcomeSpec,
  state: OutcomeEntityState | null,
  params: unknown,
): boolean {
  if (state === null) return false;
  return outcome.holds({ state, params });
}

// ─── Membership ───────────────────────────────────────────────────────────

export interface MembershipVerdict {
  matched: boolean;
  matchedBy: TargetDimension[];
  /** The anchor systems in the target that the run-as can read. */
  systemIds: string[];
  reason: string;
}

/**
 * Is the instance (by its anchor) in the target, as the run-as reader sees
 * it? Environments: an instance with an environment must be in the included
 * slices (when any are listed) and not in an excluded one; an instance
 * without an environment (a rollup) does not match a target that lists
 * environments to include.
 */
export async function evaluateMembership({
  outcome,
  target,
  anchor,
  outcomeDeps,
  reader,
}: {
  outcome: RegisteredOutcome;
  target: Target;
  anchor: { systemIds: ReadonlyArray<string>; environmentId?: string };
  outcomeDeps: OutcomeDispatchDeps;
  reader: TargetReader;
}): Promise<MembershipVerdict> {
  const out = (reason: string): MembershipVerdict => ({
    matched: false,
    matchedBy: [],
    systemIds: [],
    reason,
  });
  const includeEnvironments = target.environments ?? [];
  const excludeEnvironments = target.exclude?.environments ?? [];
  if (anchor.environmentId === undefined) {
    if (includeEnvironments.length > 0) {
      return out(
        "The instance is not an environment slice, and the target is limited to environments.",
      );
    }
  } else {
    if (excludeEnvironments.includes(anchor.environmentId)) {
      return out(`Environment "${anchor.environmentId}" is excluded.`);
    }
    if (
      includeEnvironments.length > 0 &&
      !includeEnvironments.includes(anchor.environmentId)
    ) {
      return out(
        `Environment "${anchor.environmentId}" is not one of the targeted environments.`,
      );
    }
  }

  const matchedSystems: string[] = [];
  const matchedBy = new Set<TargetDimension>();
  for (const systemId of new Set(anchor.systemIds)) {
    const membership = await matchTargetMembership({
      target,
      providers: outcomeDeps.targets,
      systemId,
      allowedDimensions: outcome.targetDimensions,
    });
    if (!membership.matched) continue;
    matchedSystems.push(systemId);
    for (const dimension of membership.matchedBy) matchedBy.add(dimension);
  }
  if (matchedSystems.length === 0) {
    return out("None of the instance's systems is in the target.");
  }

  const systemsProvider = outcomeDeps.targets.getProvider("systems");
  if (!systemsProvider) {
    return out("No systems provider: readability cannot be checked.");
  }
  const readable = new Set(
    await systemsProvider.filterReadable({ ids: matchedSystems, reader }),
  );
  const visible = matchedSystems.filter((id) => readable.has(id));
  if (visible.length === 0) {
    return out(
      "The automation's run-as service account cannot read the matching systems.",
    );
  }
  return {
    matched: true,
    matchedBy: [...matchedBy],
    systemIds: visible,
    reason: "In the target.",
  };
}

// ─── Aggregate (first / all) ───────────────────────────────────────────────

export type AggregateVerdict =
  | { ok: true; holding: number; total: number; met: boolean }
  | { ok: false; reason: string };

/**
 * Count the target's instances and how many hold, as the run-as reader sees
 * them. N = readable members that have an instance. Fails closed above
 * {@link OUTCOME_AGGREGATE_INSTANCE_CAP} instances or on an unusable target.
 */
export async function evaluateAggregate({
  outcome,
  target,
  behavior,
  params,
  outcomeDeps,
  reader,
  entityResolverFor,
}: {
  outcome: RegisteredOutcome;
  target: Target;
  behavior: "first" | "all";
  params: unknown;
  outcomeDeps: OutcomeDispatchDeps;
  reader: TargetReader;
  entityResolverFor: DispatchDeps["entityResolverFor"];
}): Promise<AggregateVerdict> {
  if (outcome.shape !== "state" || !outcome.instancesFor) {
    return {
      ok: false,
      reason: `"${outcome.qualifiedId}" does not support behavior ${behavior}.`,
    };
  }
  const resolved = await resolveTarget({
    target,
    providers: outcomeDeps.targets,
    allowedDimensions: outcome.targetDimensions,
    reader,
  });
  const unusable = resolved.parts.filter((part) => !part.applied);
  if (unusable.length > 0) {
    return {
      ok: false,
      reason: `The target cannot be used: ${resolved.issues.map((i) => i.message).join(" ")}`,
    };
  }
  const instanceIds = [
    ...new Set(
      await outcome.instancesFor({
        systemIds: resolved.systemIds,
        environmentIds: resolved.environmentScope.include,
        excludeEnvironmentIds: resolved.environmentScope.exclude,
      }),
    ),
  ];
  if (instanceIds.length > OUTCOME_AGGREGATE_INSTANCE_CAP) {
    return {
      ok: false,
      reason: `The target covers ${countLabel({ count: instanceIds.length, singular: "item" })}; behavior ${behavior} evaluates at most ${OUTCOME_AGGREGATE_INSTANCE_CAP}. Narrow the target or use behavior each.`,
    };
  }
  const read: EntityKindResolver | undefined = entityResolverFor?.(
    outcome.entityKind,
  );
  if (!read) {
    return {
      ok: false,
      reason: `Entity kind "${outcome.entityKind}" cannot be read.`,
    };
  }
  let total = 0;
  let holding = 0;
  for (let i = 0; i < instanceIds.length; i += READ_CHUNK) {
    const chunk = instanceIds.slice(i, i + READ_CHUNK);
    const states = await read(chunk);
    for (const id of chunk) {
      const state = states[id];
      if (!state) continue;
      total++;
      if (outcome.holds({ state, params })) holding++;
    }
  }
  const met = behavior === "first" ? holding >= 1 : total > 0 && holding === total;
  return { ok: true, holding, total, met };
}

// ─── The gate ──────────────────────────────────────────────────────────────

export interface EvaluateOutcomeGateArgs {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerId: string;
  source: OutcomeSource;
  /** The domain payload (the kind's `toPayload`); outcome fields are added. */
  basePayload: Record<string, unknown>;
  /**
   * Whether the service account may read what the change is about. When it may
   * not, nothing fires and no latch is set, but an outcome that ended still
   * re-arms the trigger.
   */
  readable: boolean;
  /** The delivery the gate decides for, see `settleLatch`. */
  dispatchKey?: string;
}

/**
 * Whether an outcome trigger fires. Skips only what is decided; an error of the
 * reads behind the decision (membership, states, latch) is thrown, so the event
 * is delivered again instead of being lost.
 */
export async function evaluateOutcomeGate(
  args: EvaluateOutcomeGateArgs,
): Promise<OutcomeGateResult> {
  const { deps, automation, trigger, triggerId, source, basePayload, readable, dispatchKey } =
    args;
  const outcomeDeps = deps.outcomes;
  if (!outcomeDeps) return skip("Outcome triggers are not available.");
  const outcome = outcomeDeps.outcomes.getOutcome(trigger.event);
  if (!outcome) {
    return skip(`Outcome "${trigger.event}" is not registered on this instance.`);
  }
  const target = trigger.target;
  if (!target) return skip("The trigger does not say which systems it is about.");
  if (isSubjectTarget(target)) return skip(TRIGGER_SUBJECT_TARGET_SKIP);
  const behavior = trigger.behavior ?? "each";
  if (behavior !== "each" && outcome.shape !== "state") {
    return skip(`Behavior ${behavior} needs a state outcome.`);
  }
  if (!automation.runAs) {
    return skip("The automation has no run-as service account.");
  }

  let params: unknown;
  try {
    params = await parseOutcomeParams(outcome, trigger.config);
  } catch (error) {
    return skip(`The outcome parameters are invalid: ${extractErrorMessage(error)}`);
  }

  const reader = await outcomeDeps.readerForApplication(automation.runAs);
  const outcomeInfo = { id: outcome.qualifiedId, params };

  if (source.kind === "membership") {
    // Only aggregates depend on who is in the target.
    if (behavior === "each") {
      return skip("Membership changes only re-evaluate behavior first / all.");
    }
    return await settleAggregate({
      deps,
      outcomeDeps,
      outcome,
      automation,
      trigger,
      triggerId,
      behavior,
      params,
      reader,
      payload: {
        ...basePayload,
        outcome: outcomeInfo,
        target: { matchedBy: [source.change.dimension] },
      },
      readable,
      dispatchKey,
    });
  }

  const { changed } = source;
  const prev = changed.prev;
  const next = changed.next;
  const anchor = outcome.anchor({
    entityId: changed.id,
    state: next ?? prev ?? {},
  });
  const membership = await evaluateMembership({
    outcome,
    target,
    anchor,
    outcomeDeps,
    reader,
  });
  if (!membership.matched) return skip(membership.reason);

  const payload = {
    ...basePayload,
    entity: { kind: changed.kind, id: changed.id },
    outcome: outcomeInfo,
    target: { matchedBy: membership.matchedBy },
    // Where the instance sits in the target: becomes the run's subject
    // ("This run's system"). Only the anchor systems the run-as can read
    // and the target matched.
    anchor: {
      systemIds: membership.systemIds,
      ...(anchor.environmentId === undefined
        ? {}
        : { environmentId: anchor.environmentId }),
    },
  };

  if (outcome.shape === "event") {
    if (!readable) return skip(UNREADABLE_CHANGE_SKIP);
    return outcome.matches({ changed, params })
      ? { fire: true, payload, contextKey: changed.id, reason: "The event matched." }
      : skip("The change does not match the outcome.");
  }

  const before = holdsSafely(outcome, prev, params);
  const after = holdsSafely(outcome, next, params);
  if (before === after) {
    return skip(
      after ? "The outcome already held." : "The outcome does not hold.",
    );
  }

  if (behavior === "each") {
    if (after && !readable) return skip(UNREADABLE_CHANGE_SKIP);
    return after
      ? { fire: true, payload, contextKey: changed.id, reason: "The outcome started to hold." }
      : {
          fire: false,
          reason: "The outcome stopped holding.",
          cancelDwellContextKey: changed.id,
        };
  }

  return await settleAggregate({
    deps,
    outcomeDeps,
    outcome,
    automation,
    trigger,
    triggerId,
    behavior,
    params,
    reader,
    payload,
    readable,
    dispatchKey,
  });
}

async function settleAggregate({
  deps,
  outcomeDeps,
  outcome,
  automation,
  trigger,
  triggerId,
  behavior,
  params,
  reader,
  payload,
  readable,
  dispatchKey,
}: {
  deps: DispatchDeps;
  outcomeDeps: OutcomeDispatchDeps;
  outcome: RegisteredOutcome;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerId: string;
  behavior: "first" | "all";
  params: unknown;
  reader: TargetReader;
  payload: Record<string, unknown>;
  readable: boolean;
  dispatchKey: string | undefined;
}): Promise<OutcomeGateResult> {
  const target = trigger.target;
  if (!target) return skip("The trigger does not say which systems it is about.");
  if (isSubjectTarget(target)) return skip(TRIGGER_SUBJECT_TARGET_SKIP);
  const fingerprint = outcomeTriggerFingerprint(trigger);
  const lockKey = `automation.outcome-latch:${automation.id}:${triggerId}`;
  const locked = outcomeDeps.withLatchLock
    ? <T>(fn: () => Promise<T>) => outcomeDeps.withLatchLock!(lockKey, fn)
    : <T>(fn: () => Promise<T>) => fn();

  return locked(async (): Promise<OutcomeGateResult> => {
    const verdict = await evaluateAggregate({
      outcome,
      target,
      behavior,
      params,
      outcomeDeps,
      reader,
      entityResolverFor: deps.entityResolverFor,
    });
    if (!verdict.ok) {
      deps.logger.warn(
        `Outcome trigger ${automation.id}/${triggerId} did not evaluate: ${verdict.reason}`,
      );
      return skip(verdict.reason);
    }
    if (verdict.met && !readable) return skip(UNREADABLE_CHANGE_SKIP);
    const { fired } = await settleLatch({
      store: outcomeDeps.latchStore,
      automationId: automation.id,
      triggerId,
      fingerprint,
      met: verdict.met,
      dispatchKey,
    });
    const members = `${verdict.holding} of ${verdict.total} targeted instances hold`;
    if (fired) {
      return {
        fire: true,
        payload: {
          ...payload,
          members: { holding: verdict.holding, total: verdict.total },
        },
        contextKey: OUTCOME_TARGET_CONTEXT_KEY,
        reason: `${members}; behavior ${behavior} is met.`,
      };
    }
    if (!verdict.met) {
      return {
        fire: false,
        reason: `${members}; behavior ${behavior} is not met (re-armed).`,
        cancelDwellContextKey: OUTCOME_TARGET_CONTEXT_KEY,
      };
    }
    return skip(`${members}; already fired for this period (latched).`);
  });
}

// ─── Dwell re-confirm ──────────────────────────────────────────────────────

/**
 * Re-confirm, when an outcome trigger's `for:` dwell expires, that the
 * outcome still holds: for `each` the instance is re-read through the durable
 * entity `read` and must still be in the target; `first` / `all` re-evaluate
 * the aggregate (without touching the latch). Event outcomes have nothing to
 * re-confirm.
 */
export async function reconfirmOutcomeDwell({
  deps,
  automation,
  trigger,
  contextKey,
}: {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  contextKey: string | null;
}): Promise<{ holds: boolean; reason: string }> {
  const outcomeDeps = deps.outcomes;
  const outcome = outcomeDeps?.outcomes.getOutcome(trigger.event);
  if (!outcomeDeps || !outcome) {
    return { holds: false, reason: "The outcome is not registered." };
  }
  if (outcome.shape === "event") {
    return { holds: true, reason: "Event outcomes have nothing to re-confirm." };
  }
  const target = trigger.target;
  if (!target || !automation.runAs) {
    return { holds: false, reason: "No target or run-as." };
  }
  const params = await parseOutcomeParams(outcome, trigger.config);
  const reader = await outcomeDeps.readerForApplication(automation.runAs);
  const behavior = trigger.behavior ?? "each";

  if (behavior !== "each") {
    const verdict = await evaluateAggregate({
      outcome,
      target,
      behavior,
      params,
      outcomeDeps,
      reader,
      entityResolverFor: deps.entityResolverFor,
    });
    return verdict.ok
      ? { holds: verdict.met, reason: `${verdict.holding} of ${verdict.total} hold.` }
      : { holds: false, reason: verdict.reason };
  }

  if (contextKey === null) return { holds: false, reason: "No instance id." };
  const read = deps.entityResolverFor?.(outcome.entityKind);
  if (!read) {
    return { holds: false, reason: `Entity kind "${outcome.entityKind}" cannot be read.` };
  }
  const states = await read([contextKey]);
  const state = states[contextKey];
  if (!state) return { holds: false, reason: "The instance no longer exists." };
  if (!outcome.holds({ state, params })) {
    return { holds: false, reason: "The outcome no longer holds." };
  }
  const membership = await evaluateMembership({
    outcome,
    target,
    anchor: outcome.anchor({ entityId: contextKey, state }),
    outcomeDeps,
    reader,
  });
  return membership.matched
    ? { holds: true, reason: "The outcome still holds." }
    : { holds: false, reason: membership.reason };
}
