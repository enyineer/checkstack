/**
 * Save-time checks of the TARGETS in a definition (outcome triggers and
 * outcome conditions), run with the CALLER's reader:
 *
 *   - {@link collectTargetReadabilityIssues}: every id must exist and be
 *     readable by the caller (RLAC). One blocking issue per id, with its path. Unknown ids are
 *     issues at save time (the runtime tolerates a deleted id: it simply
 *     selects nothing). Enforced by `createAutomation` / `updateAutomation`
 *     and reported by `validateDefinition` (which `automation.propose` and
 *     `automation.update` run as the user), so the editor, the AI and a direct
 *     API call all see the same verdict. GitOps reconcile is trusted and does
 *     not run it, like the run-as bind check.
 *   - {@link collectTargetWarnings}: non-blocking advice (an empty target, a
 *     first / all trigger over more instances than the runtime evaluates, a
 *     behavior all over a large, changing group).
 *
 * The readability verdict itself is the target provider's `assertReadable`
 * (catalog: the same read scopes and team grants its own read procedures
 * apply), called through the reader the router builds for the caller with
 * `createCallerTargetReader`. Nothing is cached: every call re-reads, so the
 * verdict is the same on every pod.
 */
import { countLabel, resolveText, noLongerExistsText } from "@checkstack/common";
import {
  isBuiltinTargetDimension,
  isSubjectTarget,
  selectionDimensions,
  selectionIds,
  type AutomationDefinition,
  type Target,
  type TargetDimension,
  type TargetSelection,
} from "@checkstack/automation-common";

import { OUTCOME_AGGREGATE_INSTANCE_CAP } from "../dispatch/outcome-gate";
import type { TriggerRegistry } from "../trigger-registry";
import { collectOutcomeConditions, MAX_OUTCOME_CONDITION_INSTANCES } from "./outcome-conditions";
import type { OutcomeRegistry } from "./outcome-registry";
import type { TargetReader } from "@checkstack/automation-backend-api";
import { resolveTarget, type TargetProviderLookup } from "./target-resolver";

export interface TargetCheckIssue {
  path: Array<string | number>;
  message: string;
}

/** One target in a definition: where it is and what it is for. */
export interface LocatedTarget {
  /** Path of the `target` object, e.g. `["triggers", 0, "target"]`. */
  path: Array<string | number>;
  target: Target;
  /** The outcome id (trigger event / condition id). */
  outcomeId: string;
  source: "trigger" | "condition";
  /** Trigger behavior (triggers only). */
  behavior?: "each" | "first" | "all";
}

/** Every target in a definition: outcome triggers and outcome conditions. */
export function collectTargets(
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">,
): LocatedTarget[] {
  const found: LocatedTarget[] = [];
  for (const [i, trigger] of definition.triggers.entries()) {
    if (!trigger.target) continue;
    found.push({
      path: ["triggers", i, "target"],
      target: trigger.target,
      outcomeId: trigger.event,
      source: "trigger",
      behavior: trigger.behavior ?? "each",
    });
  }
  for (const { body, path } of collectOutcomeConditions(definition)) {
    found.push({
      path: [...path, "target"],
      target: body.target,
      outcomeId: body.id,
      source: "condition",
    });
  }
  return found;
}

/** One id a target references, with its path. */
interface TargetIdRef {
  dimension: TargetDimension;
  id: string;
  path: Array<string | number>;
}

function idRefsOf(located: LocatedTarget): TargetIdRef[] {
  const refs: TargetIdRef[] = [];
  const add = (
    selection: TargetSelection | undefined,
    base: Array<string | number>,
  ) => {
    for (const dimension of selectionDimensions(selection)) {
      const path =
        isBuiltinTargetDimension(dimension) ? [...base, dimension] : [...base, "extra", dimension];
      for (const [index, id] of selectionIds({ selection, dimension }).entries()) {
        refs.push({ dimension, id, path: [...path, index] });
      }
    }
  };
  add(located.target, located.path);
  add(located.target.exclude, [...located.path, "exclude"]);
  return refs;
}

const NOUN: Record<string, string> = {
  systems: "system",
  groups: "group",
  environments: "environment",
  teams: "team",
};

/** The issue's `path` says which entry is meant; the sentence names no id. */
export const unreadableTargetMessage = (dimension: TargetDimension) =>
  `You cannot read this ${NOUN[dimension] ?? dimension} (or, for a group, every system in it), so you cannot target it. Pick one you can see, or ask someone who can read it to make this change.`;

export const unknownTargetMessage = (dimension: TargetDimension) =>
  `${noLongerExistsText({ thing: NOUN[dimension] ?? dimension })} Pick it again with searchTargetOptions.`;

/**
 * Every target id that does not exist or that the caller cannot read, one
 * issue per occurrence (an id listed twice yields two issues, each with its
 * own path). One `resolveSystems` and one `assertReadable` call per
 * dimension, over the de-duplicated ids of the whole definition. A dimension
 * without a provider is skipped here (the dimension check reports it).
 *
 * `tolerateUnknownIds` (update): ids already stored on the automation that
 * no longer exist are not reported, so editing an automation whose group was
 * deleted since is not blocked by that group. Readability is always checked.
 */
export async function collectTargetReadabilityIssues({
  definition,
  providers,
  reader,
  tolerateUnknownIds,
}: {
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">;
  providers: TargetProviderLookup;
  reader: TargetReader;
  tolerateUnknownIds?: ReadonlySet<string>;
}): Promise<TargetCheckIssue[]> {
  const refs = collectTargets(definition).flatMap((located) => idRefsOf(located));
  if (refs.length === 0) return [];

  const unknown = new Map<TargetDimension, Set<string>>();
  const unreadable = new Map<TargetDimension, Set<string>>();
  for (const dimension of new Set(refs.map((r) => r.dimension))) {
    const ids = [
      ...new Set(refs.filter((r) => r.dimension === dimension).map((r) => r.id)),
    ];
    if (ids.length === 0) continue;
    const provider = providers.getProvider(dimension);
    if (!provider) continue;
    const [resolution, readability] = await Promise.all([
      provider.resolveSystems({ ids }),
      provider.assertReadable({ ids, reader }),
    ]);
    unknown.set(dimension, new Set(resolution.unknownIds));
    unreadable.set(dimension, new Set(readability.unreadableIds));
  }

  const issues: TargetCheckIssue[] = [];
  for (const ref of refs) {
    if (unknown.get(ref.dimension)?.has(ref.id)) {
      if (tolerateUnknownIds?.has(`${ref.dimension}:${ref.id}`)) continue;
      issues.push({ path: ref.path, message: unknownTargetMessage(ref.dimension) });
    } else if (unreadable.get(ref.dimension)?.has(ref.id)) {
      issues.push({
        path: ref.path,
        message: unreadableTargetMessage(ref.dimension),
      });
    }
  }
  return issues;
}

/** `dimension:id` of every target id in a definition (for `tolerateUnknownIds`). */
export function targetIdKeys(
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">,
): Set<string> {
  return new Set(
    collectTargets(definition)
      .flatMap((located) => idRefsOf(located))
      .map((ref) => `${ref.dimension}:${ref.id}`),
  );
}

// ─── Warnings ──────────────────────────────────────────────────────────────

/**
 * Above this many instances a behavior `all` trigger over a group, team or
 * environment is warned about: one member that never holds (or flaps) keeps
 * the whole target from ever firing, and membership changes re-evaluate it.
 */
export const ALL_BEHAVIOR_LARGE_TARGET_HINT = 20;

/** Dimensions whose membership changes without editing the automation. */
const VOLATILE_DIMENSIONS: ReadonlyArray<TargetDimension> = [
  "groups",
  "teams",
  "environments",
];

/**
 * Non-blocking warnings about the targets, as the caller sees them. A target
 * whose ids have problems is skipped (the blocking issue says why). Never
 * throws for a provider failure: a warning is advice, so a failing read just
 * yields no warning for that target.
 */
export async function collectTargetWarnings({
  definition,
  providers,
  outcomes,
  triggerRegistry,
  reader,
}: {
  definition: Pick<AutomationDefinition, "triggers" | "conditions" | "actions">;
  providers: TargetProviderLookup;
  outcomes: Pick<OutcomeRegistry, "getOutcome">;
  triggerRegistry?: Pick<TriggerRegistry, "getTrigger">;
  reader: TargetReader;
}): Promise<TargetCheckIssue[]> {
  const warnings: TargetCheckIssue[] = [];
  for (const located of collectTargets(definition)) {
    // "This run's system" resolves per run; `collectSubjectWarnings` covers it.
    if (isSubjectTarget(located.target)) continue;
    const outcome = outcomes.getOutcome(located.outcomeId);
    if (!outcome) continue;
    if (
      located.source === "trigger" &&
      triggerRegistry &&
      !triggerRegistry.getTrigger(located.outcomeId)?.outcome
    ) {
      continue;
    }
    try {
      const resolved = await resolveTarget({
        target: located.target,
        providers,
        allowedDimensions: outcome.targetDimensions,
        outcomeLabel: resolveText(outcome.label),
        reader,
      });
      if (resolved.issues.length > 0) continue;
      if (resolved.systemIds.length === 0) {
        warnings.push({
          path: located.path,
          message:
            resolved.hiddenSystemIds.length > 0
              ? `This target matches only systems you cannot see (${resolved.hiddenSystemIds.length}), so it never ${located.source === "trigger" ? "fires" : "holds"} for you. Check it with previewTarget.`
              : `This target matches no systems right now, so it never ${located.source === "trigger" ? "fires" : "passes"} until systems join it. Check it with previewTarget.`,
        });
        continue;
      }

      const aggregate =
        located.source === "condition" ||
        located.behavior === "first" ||
        located.behavior === "all";
      if (!aggregate || !outcome.instancesFor) continue;
      const instances = await outcome.instancesFor({
        systemIds: resolved.systemIds,
        environmentIds: resolved.environmentScope.include,
        excludeEnvironmentIds: resolved.environmentScope.exclude,
      });
      const count = new Set(instances).size;
      const cap =
        located.source === "condition"
          ? MAX_OUTCOME_CONDITION_INSTANCES
          : OUTCOME_AGGREGATE_INSTANCE_CAP;
      if (count > cap) {
        warnings.push({
          path: located.path,
          message:
            located.source === "condition"
              ? `This target covers ${countLabel({ count, singular: "item" })}; a condition reads at most ${cap} and is not met above that. Narrow the target.`
              : `This target covers ${countLabel({ count, singular: "item" })}; behavior ${located.behavior} evaluates at most ${cap} and never fires above that. Narrow the target or use behavior each.`,
        });
        continue;
      }
      const volatile = VOLATILE_DIMENSIONS.some(
        (dimension) => selectionIds({ selection: located.target, dimension }).length > 0,
      );
      if (
        located.source === "trigger" &&
        located.behavior === "all" &&
        volatile &&
        count > ALL_BEHAVIOR_LARGE_TARGET_HINT
      ) {
        warnings.push({
          path: [...located.path.slice(0, -1), "behavior"],
          message: `Behavior all over ${countLabel({ count, singular: "item" })} of a group, team or environment rarely fires: one member that never holds keeps it from firing, and members joining re-arm it. Consider behavior first, or each with a window.`,
        });
      }
    } catch {
      // Advice only: a provider failure yields no warning.
    }
  }
  return warnings;
}
