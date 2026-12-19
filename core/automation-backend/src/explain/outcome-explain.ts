/**
 * "Why did (or would) this outcome trigger fire?" for `checkEvent` /
 * `explainRun`: the outcome gate (`dispatch/outcome-gate.ts`) step by step,
 * in plain words, WITHOUT settling a latch or starting anything:
 *
 *   Target   -> is the member in the target, and why ("In group Payments",
 *               "Excluded by exclude.systems"), as the run-as account sees it;
 *   Outcome edge -> did the outcome start to hold (`!holds(prev) && holds(next)`)
 *               or did the event outcome match;
 *   Behaviour -> each fires for the member; first / all count the target's
 *               instances (holding / total) and read the latch.
 *
 * The filter and the conditions follow in `checkEvent` as for any trigger.
 * Every read goes through the providers and the durable entity `read`, like
 * dispatch, so the answer is the one dispatch would reach on any pod.
 */
import { SYSTEM_ACTOR, extractErrorMessage, resolveText } from "@checkstack/common";
import { selectionIds } from "@checkstack/automation-common";
import type {
  EntityChanged,
  ExplanationItem,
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

const UNION: ReadonlyArray<TargetDimension> = ["systems", "groups", "teams"];

const NOUN: Record<TargetDimension, string> = {
  systems: "system",
  groups: "group",
  environments: "environment",
  teams: "team",
};

export interface OutcomeTriggerExplanation {
  matched: boolean;
  items: ExplanationItem[];
  outcome: OutcomeCheck;
}

/** The source of an outcome check: a change of one instance, or none. */
export type OutcomeCheckSource =
  | { kind: "change"; changed: EntityChanged }
  | { kind: "none"; note: string };

// ─── Membership with reasons ─────────────────────────────────────────────

/** Name an id of a dimension as the reader sees it (else the bare id). */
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
    return names.get(id) ?? id;
  };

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
      return out(
        `Excluded by exclude.environments (${await envName(anchor.environmentId)}).`,
      );
    }
    if (
      includeEnvironments.length > 0 &&
      !includeEnvironments.includes(anchor.environmentId)
    ) {
      return out(
        `Environment ${await envName(anchor.environmentId)} is not one of the targeted environments.`,
      );
    }
  }

  const reasons: string[] = [];
  const matchedSystems: string[] = [];
  let lastMiss = "None of the instance's systems is in the target.";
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
        `${NOUN[dimension]} ${hits.map((id) => names.get(id) ?? id).join(", ")}`,
      );
    }
    let scopeNote: string | undefined;
    const envHits = allowed.has("environments")
      ? await idsSelecting({ outcomeDeps, selection: target, dimension: "environments", systemId })
      : undefined;
    if (envHits !== undefined) {
      if (envHits.length === 0) {
        lastMiss = "The system is not linked to any targeted environment.";
        continue;
      }
      const names = await namesFor({ outcomeDeps, dimension: "environments", ids: envHits, reader });
      scopeNote = `environment ${envHits.map((id) => names.get(id) ?? id).join(", ")}`;
    }
    if (hasUnion && includedBy.length === 0) {
      lastMiss = "The system is not in any targeted system, group or team.";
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
      excludedBy = `Excluded by exclude.${dimension} (${hits.map((id) => names.get(id) ?? id).join(", ")}).`;
      break;
    }
    if (excludedBy) {
      lastMiss = excludedBy;
      continue;
    }
    matchedSystems.push(systemId);
    const parts = [...includedBy, ...(scopeNote ? [scopeNote] : [])];
    reasons.push(`In ${parts.join(", in ")}.`);
  }
  if (matchedSystems.length === 0) return out(lastMiss);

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
      "The automation's run-as service account cannot read this system, so it does not count.",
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
  const items: ExplanationItem[] = [];
  const fail = (title: string, detail?: string, suggestion?: string) => {
    items.push({ kind: "trigger", tone: "error", title, detail, suggestion });
    return { matched: false, items, outcome: check };
  };

  const outcomeDeps = deps.outcomes;
  const outcome = outcomeDeps?.outcomes.getOutcome(trigger.event);
  if (!outcomeDeps || !outcome) {
    return fail(
      `Target: outcome "${trigger.event}" is not available on this instance`,
      "The plugin that provides it may not be installed.",
    );
  }
  const target = trigger.target;
  if (!target) {
    return fail("Target: the outcome trigger has no target", undefined, "Pick the systems, groups, environments or teams it is about.");
  }
  if (!automation.runAs) {
    return fail(
      "Target: the automation has no run-as service account",
      "Membership is checked as the run-as account, so nothing can match.",
      "Pick a service account the automation runs as.",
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
        "Target: the target cannot be used",
        resolved.issues.map((issue) => issue.message).join(" "),
        "Fix the target in the editor; previewTarget shows what it matches.",
      );
    }
    const targetSummary = `The target matches ${resolved.systemIds.length} system(s) the run-as account can read${resolved.hiddenSystemIds.length > 0 ? ` (${resolved.hiddenSystemIds.length} hidden from it)` : ""}.`;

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
      const memberName = anchor.systemIds.map((id) => systemNames.get(id) ?? id).join(", ");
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
          ? `Target: ${memberName || changed.id} is in the target`
          : `Target: ${memberName || changed.id} is not in the target`,
        detail: `${membership.reason} ${targetSummary}`,
        suggestion: membership.inTarget
          ? undefined
          : "Add the system (or a group, environment or team it is in) to the target, or remove the exclusion.",
      });
      if (!membership.inTarget) matched = false;

      // Outcome edge.
      if (outcome.shape === "event") {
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
          title: hit ? `Outcome: "${label}" matches this change` : `Outcome: this change is not "${label}"`,
          detail: hit ? undefined : `The outcome's parameters are ${JSON.stringify(params ?? {})}.`,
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
              ? `Outcome edge: "${label}" started to hold`
              : verdict === "falling"
                ? `Outcome edge: "${label}" stopped holding (this re-arms and cancels a pending wait)`
                : verdict === "unchanged"
                  ? after
                    ? `Outcome edge: "${label}" already held before this change`
                    : `Outcome edge: "${label}" does not hold`
                  : `Outcome edge: could not tell whether "${label}" holds`,
          detail: `Before the change: ${before === undefined ? "unknown" : before ? "holds" : "does not hold"}. After: ${after === undefined ? "unknown" : after ? "holds" : "does not hold"}. A trigger fires on the change from not holding to holding.`,
        });
        if (behavior === "each" && !edgeOk) matched = false;
      }
    } else {
      items.push({
        kind: "trigger",
        tone: behavior === "each" ? "warn" : "info",
        title: "Target: the event names no member",
        detail: `${source.note} ${targetSummary}`,
        suggestion:
          behavior === "each"
            ? "Pick a member to check the event it would see (its current state and last change)."
            : undefined,
      });
      if (behavior === "each") matched = false;
    }

    // Behaviour.
    if (behavior === "each") {
      items.push({
        kind: "trigger",
        tone: matched ? "ok" : "info",
        title: matched
          ? "Behaviour each: fires for this member"
          : "Behaviour each: fires once per member whose outcome starts to hold",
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
          title: `Behaviour ${behavior}: ${verdict.holding} of ${verdict.total} targeted instances hold`,
          detail: verdict.met
            ? latched
              ? `Behaviour ${behavior} is met, but it already fired for this period (latched). It fires again after it stops being met.`
              : `Behaviour ${behavior} is met and not latched: it fires.`
            : behavior === "first"
              ? "None holds, so first is not met."
              : verdict.total === 0
                ? "The target has no instances, so all is never met."
                : "Not every instance holds, so all is not met.",
        });
        if (!wouldFire) matched = false;
      } else {
        items.push({
          kind: "trigger",
          tone: "error",
          title: `Behaviour ${behavior}: cannot be evaluated`,
          detail: verdict.reason,
        });
        matched = false;
      }
    }
    return { matched, items, outcome: check };
  } catch (error) {
    return fail("Target: the outcome check failed", extractErrorMessage(error));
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
      reason: "In the target.",
    });
  }
  const names = await namesFor({
    outcomeDeps,
    dimension: "systems",
    ids: [...allSystems],
    reader,
  });
  for (const verdict of verdicts) {
    const name = verdict.systemIds.map((s) => names.get(s) ?? s).join(", ");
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
 * A realistic `EntityChanged` for one instance: `next` is its current state,
 * `prev` is that state with the fields of its LAST recorded change set back
 * to their previous values (every field logged at that same moment). No
 * recorded change: `prev` is null, as if the instance was just created.
 */
export function buildMemberChange({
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
}): EntityChanged {
  const latest = transitions[0];
  let prev: OutcomeEntityState | null = null;
  const changedFields: string[] = [];
  if (latest) {
    const at = latest.transitionedAt.getTime();
    prev = { ...current };
    for (const t of transitions) {
      if (t.transitionedAt.getTime() !== at || changedFields.includes(t.field)) continue;
      prev[t.field] = parseFieldValue(t.fromValue, current[t.field]);
      changedFields.push(t.field);
    }
  }
  const delta: Record<string, unknown> = {};
  for (const field of changedFields) delta[field] = current[field];
  return {
    kind,
    id: instanceId,
    prev,
    next: current,
    delta: prev === null ? { ...current } : delta,
    changedFields: prev === null ? Object.keys(current) : changedFields,
    actor: SYSTEM_ACTOR,
    occurredAt: (latest?.transitionedAt ?? now).toISOString(),
  };
}
