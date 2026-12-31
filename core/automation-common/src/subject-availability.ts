/**
 * Where a condition on "this run's system" (`target: { subject: true }`) can
 * see a subject. ONE pure function shared by the backend's save-time warning
 * and the editor's "This run's system" chip, so the two cannot drift.
 *
 * A condition sees a subject when a trigger of the automation provides one
 * (`TriggerInfo.providesSubject`) or a `set_subject` step MAY have run
 * before it on some path:
 *
 * - top-level conditions run before every step, so only triggers count;
 * - a list of steps accumulates in order;
 * - every `when` of a `choose` sees what ran before the `choose`, and each
 *   branch (and `else`) starts from there too; after the `choose`, a
 *   `set_subject` in any branch counts (it may have run);
 * - `parallel` branches start from what ran before; afterwards any counts;
 * - a `repeat` body starts from what ran before (its first iteration);
 * - a disabled step never runs.
 */
import {
  FIND_ARTIFACT_KEY_SUBJECT,
  type ActionInput,
  type AutomationDefinition,
  type ConditionInput,
  type OutcomeCondition,
} from "./schemas";
import { isSubjectTarget } from "./target-schema";
import { anyTriggerProvidesSubject, type TriggerSubjectProvision } from "./run-subject";

export const NO_SUBJECT_SOURCE_MESSAGE =
  "This condition is about this run's system, but no trigger of this automation is about a system and no set_subject step runs before it, so the run never has a system here and the condition always uses its \"If the run has no system\" setting. Use a trigger that is about a system (an outcome trigger), add a set_subject step before it, or target specific systems.";

export const NO_SUBJECT_FOR_FIND_KEY_MESSAGE =
  "This step looks for an artifact about this run's system, but no trigger of this automation is about a system and no set_subject step runs before it, so the run never has a system here and the step never finds anything. Use a trigger that is about a system, add a set_subject step before it, or use a key template.";

/** A `find_artifact` step with `key: subject`, in document order. */
export interface SubjectKeyFindPlacement {
  /** Path to `find_artifact.key`. */
  path: Array<string | number>;
  /** Whether a `set_subject` step may have run before this step. */
  subjectSetBefore: boolean;
}

/** One outcome condition in a definition, in document order. */
export interface OutcomeConditionPlacement {
  /** Path to the `outcome` object, e.g. `["conditions", 0, "not", "outcome"]`. */
  path: Array<string | number>;
  /** The `outcome` object itself (same reference as in the definition). */
  body: OutcomeCondition["outcome"];
  /** Whether a `set_subject` step may have run before this condition. */
  subjectSetBefore: boolean;
}

function outcomeLeaves(
  condition: ConditionInput,
  path: Array<string | number>,
  found: Array<{ body: OutcomeCondition["outcome"]; path: Array<string | number> }>,
): void {
  if (typeof condition !== "object" || condition === null) return;
  if ("and" in condition) {
    for (const [i, child] of condition.and.entries()) outcomeLeaves(child, [...path, "and", i], found);
  } else if ("or" in condition) {
    for (const [i, child] of condition.or.entries()) outcomeLeaves(child, [...path, "or", i], found);
  } else if ("not" in condition) {
    outcomeLeaves(condition.not, [...path, "not"], found);
  } else if ("outcome" in condition) {
    found.push({ body: condition.outcome, path: [...path, "outcome"] });
  }
}

function placeCondition(
  condition: ConditionInput,
  path: Array<string | number>,
  subjectSetBefore: boolean,
  out: OutcomeConditionPlacement[],
): void {
  const found: Array<{ body: OutcomeCondition["outcome"]; path: Array<string | number> }> = [];
  outcomeLeaves(condition, path, found);
  for (const leaf of found) out.push({ ...leaf, subjectSetBefore });
}

/** Walk a step list; returns whether a set_subject may have run by its end. */
function walkSteps(
  actions: ReadonlyArray<ActionInput>,
  basePath: Array<string | number>,
  setBefore: boolean,
  out: OutcomeConditionPlacement[],
  finds: SubjectKeyFindPlacement[] = [],
): boolean {
  let set = setBefore;
  for (const [i, action] of actions.entries()) {
    set = walkStep(action, [...basePath, i], set, out, finds);
  }
  return set;
}

/** Walk one step; returns whether a set_subject may have run after it. */
function walkStep(
  action: ActionInput,
  path: Array<string | number>,
  set: boolean,
  out: OutcomeConditionPlacement[],
  finds: SubjectKeyFindPlacement[],
): boolean {
  if (action.enabled === false) return set;
  if ("set_subject" in action) return true;
  if ("find_artifact" in action) {
    if (action.find_artifact.key?.trim() === FIND_ARTIFACT_KEY_SUBJECT) {
      finds.push({ path: [...path, "find_artifact", "key"], subjectSetBefore: set });
    }
    return set;
  }
  if ("choose" in action) {
    let after = set;
    for (const [b, branch] of action.choose.entries()) {
      placeCondition(branch.when, [...path, "choose", b, "when"], set, out);
      after = walkSteps(branch.sequence, [...path, "choose", b, "sequence"], set, out, finds) || after;
    }
    if (action.else) after = walkSteps(action.else, [...path, "else"], set, out, finds) || after;
    return after;
  }
  if ("condition" in action) {
    placeCondition(action.condition, [...path, "condition"], set, out);
    return set;
  }
  if ("wait_until" in action) {
    placeCondition(action.wait_until.condition, [...path, "wait_until", "condition"], set, out);
    return set;
  }
  if ("parallel" in action) {
    let after = set;
    for (const [b, branch] of action.parallel.entries()) {
      after = walkStep(branch, [...path, "parallel", b], set, out, finds) || after;
    }
    return after;
  }
  if ("sequence" in action) return walkSteps(action.sequence, [...path, "sequence"], set, out, finds);
  if ("repeat" in action) {
    return walkSteps(action.repeat.sequence, [...path, "repeat", "sequence"], set, out, finds) || set;
  }
  return set;
}

/**
 * Every outcome condition of a definition (top-level conditions and every
 * step), in document order, with whether a `set_subject` may have run first.
 */
export function placeOutcomeConditions(
  definition: Pick<AutomationDefinition, "conditions" | "actions">,
): OutcomeConditionPlacement[] {
  const out: OutcomeConditionPlacement[] = [];
  for (const [i, condition] of definition.conditions.entries()) {
    placeCondition(condition, ["conditions", i], false, out);
  }
  walkSteps(definition.actions, ["actions"], false, out);
  return out;
}

/**
 * Conditions on this run's system that can never see a system: no trigger
 * provides a subject and no `set_subject` step may have run before them.
 * Each path points at the condition's `target.subject`.
 */
export function subjectConditionWarnings({
  definition,
  provisions,
}: {
  definition: Pick<AutomationDefinition, "conditions" | "actions">;
  /** `providesSubject` of each trigger of the automation (undefined = unknown trigger). */
  provisions: ReadonlyArray<TriggerSubjectProvision | undefined>;
}): Array<{ path: Array<string | number>; message: string }> {
  if (anyTriggerProvidesSubject(provisions)) return [];
  const finds: SubjectKeyFindPlacement[] = [];
  const conditions: OutcomeConditionPlacement[] = [];
  for (const [i, condition] of definition.conditions.entries()) {
    placeCondition(condition, ["conditions", i], false, conditions);
  }
  walkSteps(definition.actions, ["actions"], false, conditions, finds);
  return [
    ...conditions
      .filter((placement) => isSubjectTarget(placement.body.target) && !placement.subjectSetBefore)
      .map((placement) => ({
        path: [...placement.path, "target", "subject"],
        message: NO_SUBJECT_SOURCE_MESSAGE,
      })),
    ...finds
      .filter((placement) => !placement.subjectSetBefore)
      .map((placement) => ({ path: placement.path, message: NO_SUBJECT_FOR_FIND_KEY_MESSAGE })),
  ];
}

/**
 * Whether "This run's system" can be chosen for ONE condition (identified by
 * its `outcome` object, the same reference the definition holds). Unknown
 * provisions (registry loading, older backend) or a condition not found in
 * the definition never block.
 */
export function subjectAvailableFor({
  definition,
  provisions,
  body,
}: {
  definition: Pick<AutomationDefinition, "conditions" | "actions">;
  provisions: ReadonlyArray<TriggerSubjectProvision | undefined>;
  body: OutcomeCondition["outcome"];
}): boolean {
  if (anyTriggerProvidesSubject(provisions)) return true;
  if (!provisions.some((provision) => provision !== undefined)) return true;
  const placement = placeOutcomeConditions(definition).find((p) => p.body === body);
  return placement === undefined || placement.subjectSetBefore;
}
