import type { ItemDraft } from "./draft";
/**
 * "Why did (or would) this outcome trigger fire?" for `checkEvent` /
 * `explainRun`: the outcome gate (`dispatch/outcome-gate.ts`) step by step,
 * in plain words, WITHOUT settling a latch or starting anything:
 *
 *   whether the trigger covers the system, and why (as the run-as account
 *   sees it); whether the outcome just became true, or the event matched; and
 *   for "first" / "all" how many of the chosen systems are affected.
 *
 * The filter and the conditions follow in `checkEvent` as for any trigger.
 * Every read goes through the providers and the durable entity `read`, like
 * dispatch, so the answer is the one dispatch would reach on any pod.
 */
import { SYSTEM_ACTOR, countLabel, extractErrorMessage, resolveText } from "@checkstack/common";
import { selectionIds } from "@checkstack/automation-common";
import type {
  EntityChanged,
  OutcomeCheck,
  OutcomeMemberVerdict,
  Target,
  TargetDimension,
  TargetSelection,
  Trigger,
} from "@checkstack/automation-common";

import {
  evaluateAggregate,
  outcomeTriggerFingerprint,
  parseOutcomeParams,
} from "../dispatch/outcome-gate";
import type { DispatchDeps, LoadedAutomation, OutcomeDispatchDeps } from "../dispatch/types";
import type { OutcomeAnchor, OutcomeEntityState, RegisteredOutcome, TargetReader } from "@checkstack/automation-backend-api";
import { namesById, resolveTarget } from "../outcomes/target-resolver";

/** Most per-member verdicts an aggregate check lists. */
export const OUTCOME_CHECK_MEMBERS_MAX = 50;

/** Most ids per dimension named one by one in a membership reason. */
const NAMED_IDS_MAX = 50;

/** What a thing is called when the account the automation runs as may not see it. */
const HIDDEN = "one the automation may not see";

const UNION: ReadonlyArray<TargetDimension> = ["systems", "groups", "teams"];

const NOUN: Record<TargetDimension, string> = {
  systems: "system",
  groups: "group",
  environments: "environment",
  teams: "team",
};

export interface OutcomeTriggerExplanation {
  matched: boolean;
  items: ItemDraft[];
  outcome: OutcomeCheck;
}

/** The source of an outcome check: a change of one instance, or none. */
export type OutcomeCheckSource =
  | {
      kind: "change";
      changed: EntityChanged;
      /**
       * The event is a recorded firing of this very outcome with the same
       * settings: it did happen, whatever the member looks like now.
       */
      occurred?: boolean;
    }
  | {
      kind: "none";
      note: string;
      /** Set when a person picked a system: the check has nothing to look at. */
      title?: string;
    };

// ─── Membership with reasons ─────────────────────────────────────────────

/** The names of a dimension's ids the reader may see; others are absent. */
async function namesFor({
  outcomeDeps,
  dimension,
  ids,
  reader,
}: {
  outcomeDeps: OutcomeDispatchDeps;
  dimension: TargetDimension;
  ids: ReadonlyArray<string>;
  reader: TargetReader;
}): Promise<Map<string, string>> {
  const provider = outcomeDeps.targets.getProvider(dimension);
  if (!provider || ids.length === 0) return new Map();
  try {
    return namesById(await provider.describe({ ids, reader }));
  } catch {
    return new Map();
  }
}

/** The ids of `selection[dimension]` that select `systemId`. */
async function idsSelecting({
  outcomeDeps,
  selection,
  dimension,
  systemId,
}: {
  outcomeDeps: OutcomeDispatchDeps;
  selection: TargetSelection | undefined;
  dimension: TargetDimension;
  systemId: string;
}): Promise<string[] | undefined> {
  const ids = [...new Set(selectionIds({ selection, dimension }))];
  if (ids.length === 0) return undefined;
  const provider = outcomeDeps.targets.getProvider(dimension);
  if (!provider) return [];
  if (ids.length > NAMED_IDS_MAX) {
    return (await provider.containsSystem({ ids, systemId })) ? [ids[0]!] : [];
  }
  const hits: string[] = [];
  for (const id of ids) {
    if (await provider.containsSystem({ ids: [id], systemId })) hits.push(id);
  }
  return hits;
}

/**
 * Whether one instance (by its anchor) is in the target, with the reason a
 * person reads: "In group Payments", "Excluded by exclude.systems (Legacy
 * batch)", "Environment Staging is not targeted". Same semantics as
 * `evaluateMembership`, including the run-as readability filter.
 */
/** A "not in the target" verdict with its reason. */
function notInTarget(reason: string): {
  inTarget: boolean;
  reason: string;
  systemIds: string[];
} {
  return { inTarget: false, reason, systemIds: [] };
}

export async function explainMembership({
  outcome,
  target,
  anchor,
  outcomeDeps,
  reader,
}: {
  outcome: RegisteredOutcome;
  target: Target;
  anchor: OutcomeAnchor;
  outcomeDeps: OutcomeDispatchDeps;
  reader: TargetReader;
}): Promise<{ inTarget: boolean; reason: string; systemIds: string[] }> {
  const out = notInTarget;
  const allowed = new Set(outcome.targetDimensions);
  const envName = async (id: string) => {
    const names = await namesFor({ outcomeDeps, dimension: "environments", ids: [id], reader });
    return names.get(id) ?? "an environment the automation may not see";
  };

  const includeEnvironments = target.environments ?? [];
  const excludeEnvironments = target.exclude?.environments ?? [];
  if (anchor.environmentId === undefined) {
    if (includeEnvironments.length > 0) {
      return out(
        "This change is not about an environment, and the trigger is limited to some.",
      );
    }
  } else {
    if (excludeEnvironments.includes(anchor.environmentId)) {
      return out(
        `${await envName(anchor.environmentId)} is left out in the trigger.`,
      );
    }
    if (
      includeEnvironments.length > 0 &&
      !includeEnvironments.includes(anchor.environmentId)
    ) {
      return out(
        `${await envName(anchor.environmentId)} is not one of the chosen environments.`,
      );
    }
  }

  const reasons: string[] = [];
  const matchedSystems: string[] = [];
  let lastMiss = "It is not one of the chosen systems.";
  for (const systemId of new Set(anchor.systemIds)) {
    const includedBy: string[] = [];
    let hasUnion = false;
    for (const dimension of UNION) {
      if (!allowed.has(dimension)) continue;
      const hits = await idsSelecting({ outcomeDeps, selection: target, dimension, systemId });
      if (hits === undefined) continue;
      hasUnion = true;
      if (hits.length === 0) continue;
      const names = await namesFor({ outcomeDeps, dimension, ids: hits, reader });
      includedBy.push(
        `${NOUN[dimension]} ${hits.map((id) => names.get(id) ?? HIDDEN).join(", ")}`,
      );
    }
    let scopeNote: string | undefined;
    const envHits = allowed.has("environments")
      ? await idsSelecting({ outcomeDeps, selection: target, dimension: "environments", systemId })
      : undefined;
    if (envHits !== undefined) {
      if (envHits.length === 0) {
        lastMiss = "The system is in none of the chosen environments.";
        continue;
      }
      const names = await namesFor({ outcomeDeps, dimension: "environments", ids: envHits, reader });
      scopeNote = `environment ${envHits.map((id) => names.get(id) ?? HIDDEN).join(", ")}`;
    }
    if (hasUnion && includedBy.length === 0) {
      lastMiss = "It is not one of the chosen systems, groups or teams.";
      continue;
    }
    if (!hasUnion && envHits === undefined) continue;

    let excludedBy: string | undefined;
    for (const dimension of UNION) {
      const hits = await idsSelecting({
        outcomeDeps,
        selection: target.exclude,
        dimension,
        systemId,
      });
      if (!hits || hits.length === 0) continue;
      const names = await namesFor({ outcomeDeps, dimension, ids: hits, reader });
      excludedBy = `Left out in the trigger, by ${NOUN[dimension]} ${hits.map((id) => names.get(id) ?? HIDDEN).join(", ")}.`;
      break;
    }
    if (excludedBy) {
      lastMiss = excludedBy;
      continue;
    }
    matchedSystems.push(systemId);
    const parts = [...includedBy, ...(scopeNote ? [scopeNote] : [])];
    reasons.push(`Chosen by ${parts.join(" and ")}.`);
  }
  if (matchedSystems.length === 0) return out(lastMiss);

  const systemsProvider = outcomeDeps.targets.getProvider("systems");
  if (!systemsProvider) {
    return out("Checkstack could not check which systems the automation may see.");
  }
  const readable = new Set(
    await systemsProvider.filterReadable({ ids: matchedSystems, reader }),
  );
  const visible = matchedSystems.filter((id) => readable.has(id));
  if (visible.length === 0) {
    return out(
      "The account the automation runs as may not see this system, so it does not count.",
    );
  }
  return { inTarget: true, reason: reasons.join(" "), systemIds: visible };
}

// ─── The explanation ─────────────────────────────────────────────────────

function holdsOf(
  outcome: RegisteredOutcome,
  state: OutcomeEntityState | null,
  params: unknown,
): boolean | undefined {
  if (outcome.shape !== "state") return undefined;
  if (state === null) return false;
  try {
    return outcome.holds({ state, params });
  } catch {
    return undefined;
  }
}

/**
 * Explain one outcome trigger against a source (an instance change, or none
 * when the event names no instance). Never throws: a failing read becomes an
 * error item.
 */
export async function explainOutcomeTrigger({
  deps,
  automation,
  trigger,
  triggerId,
  source,
}: {
  deps: DispatchDeps;
  automation: LoadedAutomation;
  trigger: Trigger;
  triggerId: string;
  source: OutcomeCheckSource;
}): Promise<OutcomeTriggerExplanation> {
  const behavior = trigger.behavior ?? "each";
  const check: OutcomeCheck = { outcomeId: trigger.event, behavior };
  const items: ItemDraft[] = [];
  const fail = (title: string, detail?: string, suggestion?: string) => {
    items.push({ kind: "trigger", tone: "error", title, detail, suggestion });
    return { matched: false, items, outcome: check };
  };

  const outcomeDeps = deps.outcomes;
  const outcome = outcomeDeps?.outcomes.getOutcome(trigger.event);
  if (!outcomeDeps || !outcome) {
    return fail(
      "This trigger is no longer available",
      "The plugin that brings it may not be installed.",
    );
  }
  const target = trigger.target;
  if (!target) {
    return fail("No systems are chosen in the trigger", undefined, "Pick the systems, groups, environments or teams it is about.");
  }
  if (!automation.runAs) {
    return fail(
      "The automation has no account to run as",
      "It only reacts to systems that account may see.",
      "Pick one under \"Runs as\".",
    );
  }

  try {
    const reader = await outcomeDeps.readerForApplication(automation.runAs);
    const params = await parseOutcomeParams(outcome, trigger.config);
    const label = resolveText(outcome.label);

    // Target overview: what the target resolves to for the run-as account.
    const resolved = await resolveTarget({
      target,
      providers: outcomeDeps.targets,
      allowedDimensions: outcome.targetDimensions,
      outcomeLabel: label,
      reader,
    });
    if (resolved.issues.length > 0) {
      return fail(
        "The chosen systems cannot be used",
        resolved.issues.map((issue) => issue.message).join(" "),
        "Choose the systems again in the trigger.",
      );
    }
    const targetSummary = `The trigger covers ${countLabel({ count: resolved.systemIds.length, singular: "system" })}${resolved.hiddenSystemIds.length > 0 ? `, and ${resolved.hiddenSystemIds.length} more that the automation may not see` : ""}.`;

    let matched = true;
    if (source.kind === "change") {
      const { changed } = source;
      const anchor = outcome.anchor({
        entityId: changed.id,
        state: changed.next ?? changed.prev ?? {},
      });
      const membership = await explainMembership({
        outcome,
        target,
        anchor,
        outcomeDeps,
        reader,
      });
      const systemNames = await namesFor({
        outcomeDeps,
        dimension: "systems",
        ids: anchor.systemIds,
        reader,
      });
      const memberName = anchor.systemIds.map((id) => systemNames.get(id) ?? HIDDEN).join(", ");
      const before = holdsOf(outcome, changed.prev, params);
      const after = holdsOf(outcome, changed.next, params);
      check.member = {
        instanceId: changed.id,
        systemIds: [...anchor.systemIds],
        name: memberName || undefined,
        inTarget: membership.inTarget,
        holds: after,
        reason: membership.reason,
      };
      items.push({
        kind: "trigger",
        tone: membership.inTarget ? "ok" : "error",
        title: membership.inTarget
          ? `The trigger covers ${memberName || "what changed"}`
          : `The trigger does not cover ${memberName || "what changed"}`,
        detail: `${membership.reason} ${targetSummary}`,
        suggestion: membership.inTarget
          ? undefined
          : "Choose the system in the trigger, or a group, environment or team it is in.",
      });
      if (!membership.inTarget) matched = false;

      // Outcome edge.
      if (source.occurred) {
        check.edge = { verdict: "matched" };
        items.push({ kind: "trigger", tone: "ok", title: `"${label}" happened` });
      } else if (outcome.shape === "event") {
        let hit = false;
        try {
          hit = outcome.matches({ changed, params });
        } catch {
          hit = false;
        }
        check.edge = { verdict: hit ? "matched" : "not-matched" };
        items.push({
          kind: "trigger",
          tone: hit ? "ok" : "error",
          title: hit ? `"${label}" happened` : `This change is not "${label}"`,
          detail: hit ? undefined : "Compare the trigger's settings with the change.",
        });
        if (!hit) matched = false;
      } else {
        const verdict =
          before === undefined || after === undefined
            ? "unknown"
            : before === after
              ? "unchanged"
              : after
                ? "rising"
                : "falling";
        check.edge = { before, after, verdict };
        const edgeOk = verdict === "rising";
        items.push({
          kind: "trigger",
          tone: edgeOk ? "ok" : behavior === "each" ? "error" : "info",
          title:
            verdict === "rising"
              ? `"${label}" just became true`
              : verdict === "falling"
                ? `"${label}" is no longer the case`
                : verdict === "unchanged"
                  ? after
                    ? `"${label}" was already the case before this change`
                    : `"${label}" is not the case`
                  : `Checkstack could not tell whether "${label}" is the case`,
          detail: edgeOk ? undefined : "A trigger starts a run in the moment something becomes true.",
        });
        if (behavior === "each" && !edgeOk) matched = false;
      }
    } else {
      items.push({
        kind: "trigger",
        tone: behavior === "each" ? "warn" : "info",
        title: source.title ?? "The event names no system",
        detail: `${source.note} ${targetSummary}`,
        suggestion:
          behavior === "each" && source.title === undefined
            ? "Pick a system below to check the event it would cause."
            : undefined,
      });
      if (behavior === "each") matched = false;
    }

    // Behavior.
    if (behavior === "each") {
      items.push({
        kind: "trigger",
        tone: matched ? "ok" : "info",
        title: matched
          ? "It starts a run for this system"
          : "It starts one run for each system",
      });
    } else {
      const verdict = await evaluateAggregate({
        outcome,
        target,
        behavior,
        params,
        outcomeDeps,
        reader,
        entityResolverFor: deps.entityResolverFor,
      });
      if (verdict.ok) {
        const latch = await outcomeDeps.latchStore.find({
          automationId: automation.id,
          triggerId,
        });
        const latched =
          latch !== undefined && latch.fingerprint === outcomeTriggerFingerprint(trigger);
        check.aggregate = {
          holding: verdict.holding,
          total: verdict.total,
          met: verdict.met,
          latched,
        };
        check.members = await memberVerdicts({
          deps,
          outcome,
          outcomeDeps,
          reader,
          params,
          systemIds: resolved.systemIds,
          environmentScope: resolved.environmentScope,
        });
        const wouldFire = verdict.met && !latched;
        items.push({
          kind: "trigger",
          tone: wouldFire ? "ok" : verdict.met ? "info" : "error",
          title: `${verdict.holding} of ${countLabel({ count: verdict.total, singular: "system" })} affected`,
          detail: verdict.met
            ? latched
              ? behavior === "first"
                ? "It already started a run for this. It starts again after all of them recovered."
                : "It already started a run for this. It starts again after one of them recovered and all are affected again."
              : "It starts a run."
            : verdict.total === 0
              ? "None of the chosen systems has data yet."
              : behavior === "first"
                ? "It starts a run when the first of them is affected."
                : "It starts a run when all of them are affected.",
        });
        if (!wouldFire) matched = false;
      } else {
        items.push({
          kind: "trigger",
          tone: "error",
          title: "The systems could not be counted",
          detail: verdict.reason,
        });
        matched = false;
      }
    }
    return { matched, items, outcome: check };
  } catch (error) {
    return fail("The check failed", extractErrorMessage(error));
  }
}

async function memberVerdicts({
  deps,
  outcome,
  outcomeDeps,
  reader,
  params,
  systemIds,
  environmentScope,
}: {
  deps: DispatchDeps;
  outcome: RegisteredOutcome;
  outcomeDeps: OutcomeDispatchDeps;
  reader: TargetReader;
  params: unknown;
  systemIds: string[];
  environmentScope: { include?: string[]; exclude: string[] };
}): Promise<OutcomeMemberVerdict[]> {
  if (!outcome.instancesFor) return [];
  const read = deps.entityResolverFor?.(outcome.entityKind);
  if (!read) return [];
  const instanceIds = [
    ...new Set(
      await outcome.instancesFor({
        systemIds,
        environmentIds: environmentScope.include,
        excludeEnvironmentIds: environmentScope.exclude,
      }),
    ),
  ].slice(0, OUTCOME_CHECK_MEMBERS_MAX);
  if (instanceIds.length === 0) return [];
  const states = await read(instanceIds);
  const verdicts: Array<OutcomeMemberVerdict> = [];
  const allSystems = new Set<string>();
  for (const id of instanceIds) {
    const state = states[id];
    if (!state) continue;
    const anchor = outcome.anchor({ entityId: id, state });
    for (const s of anchor.systemIds) allSystems.add(s);
    verdicts.push({
      instanceId: id,
      systemIds: [...anchor.systemIds],
      inTarget: true,
      holds: holdsOf(outcome, state, params),
      reason: "Chosen in the trigger.",
    });
  }
  const names = await namesFor({
    outcomeDeps,
    dimension: "systems",
    ids: [...allSystems],
    reader,
  });
  for (const verdict of verdicts) {
    const name = verdict.systemIds.map((s) => names.get(s) ?? HIDDEN).join(", ");
    if (name) verdict.name = name;
  }
  return verdicts;
}

// ─── Building a realistic change for one member ──────────────────────────

/** The last recorded change of one field (from the transition log). */
export interface FieldTransition {
  field: string;
  fromValue: string | null;
  transitionedAt: Date;
}

/** Parse a transition-log text value back into the type the field has now. */
function parseFieldValue(raw: string | null, current: unknown): unknown {
  if (raw === null || raw === "null") return null;
  if (typeof current === "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/**
 * The recorded changes of one instance, newest first, rebuilt from its current
 * state and the transition log. `next` of the first is the current state;
 * every change's `prev` sets the fields logged at that moment back to their
 * previous values. The last one is the instance's creation (`prev` null), so
 * the list is never empty.
 */
export function buildMemberChanges({
  kind,
  instanceId,
  current,
  transitions,
  now = new Date(),
}: {
  kind: string;
  instanceId: string;
  current: OutcomeEntityState;
  /** Recent transitions of the instance, newest first. */
  transitions: ReadonlyArray<FieldTransition>;
  now?: Date;
}): EntityChanged[] {
  const byMoment = new Map<number, FieldTransition[]>();
  for (const transition of transitions) {
    const at = transition.transitionedAt.getTime();
    byMoment.set(at, [...(byMoment.get(at) ?? []), transition]);
  }
  const changes: EntityChanged[] = [];
  let next = current;
  let occurredAt = now;
  for (const moment of byMoment.values()) {
    const prev: OutcomeEntityState = { ...next };
    const changedFields: string[] = [];
    for (const t of moment) {
      if (changedFields.includes(t.field)) continue;
      prev[t.field] = parseFieldValue(t.fromValue, next[t.field]);
      changedFields.push(t.field);
    }
    const delta: Record<string, unknown> = {};
    for (const field of changedFields) delta[field] = next[field];
    occurredAt = moment[0]!.transitionedAt;
    changes.push({
      kind,
      id: instanceId,
      prev,
      next,
      delta,
      changedFields,
      actor: SYSTEM_ACTOR,
      occurredAt: occurredAt.toISOString(),
    });
    next = prev;
  }
  changes.push({
    kind,
    id: instanceId,
    prev: null,
    next,
    delta: { ...next },
    changedFields: Object.keys(next),
    actor: SYSTEM_ACTOR,
    occurredAt: occurredAt.toISOString(),
  });
  return changes;
}
