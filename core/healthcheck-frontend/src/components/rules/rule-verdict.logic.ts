/**
 * Live verdicts of the rule editor: every rule and group is evaluated
 * against the last test's result values with the shared, pure evaluator from
 * `@checkstack/common` (the same engine the run executor uses), so a rule
 * shows "Passes, got 200" while it is being edited. See
 * `rule-verdict.logic.test.ts`.
 */
import {
  evaluateAssertionSet,
  formatValue,
  isAssertionGroup,
  isValuelessOperator,
  type AssertableFieldDto,
  type AssertionVerdict,
  type GroupMode,
  type RuleOutcome,
  type RuleState,
} from "@checkstack/common";
import { findField } from "./rule-fields.logic";
import { toCheckableSet } from "./rule-issues.logic";
import {
  isGroupInput,
  locationKey,
  type AnyRuleInput,
  type AssertionItemInput,
} from "./rule-tree.logic";

export interface ItemVerdict {
  state: RuleState;
  /** Short word for the chip: "Passes", "Fails", "Skipped", "Rule error". */
  label: string;
  /** What the sample held: "got 503", "not found", or the rule error. */
  detail?: string;
  /** Full explanation (the evaluator's message) for the tooltip / description. */
  message?: string;
  /**
   * A group member whose own result does not count against the run by
   * itself (a None of member, a miss inside a passing Any of group): shown
   * neutral, never as a plain pass / fail.
   */
  neutral?: boolean;
}

export interface DraftVerdicts {
  /** Keyed by `locationKey` ("2" or "2.0"); absent for incomplete rules. */
  items: Map<string, ItemVerdict>;
  /** The verdict of the whole set against the sample (complete rules only). */
  verdict: AssertionVerdict;
}

export const VERDICT_STATE_LABELS: Record<RuleState, string> = {
  pass: "Passes",
  fail: "Fails",
  skipped: "Skipped",
  error: "Rule error",
};

/**
 * The chip word of a group member. Inside "None of" a member that holds is
 * a match that counts against the group and one that does not hold is
 * fine; inside a passing "Any of" a member that does not hold is fine too.
 * A missing field or a rule error reads as usual (it fails the group).
 */
export function memberVerdictLabel({
  state,
  reason,
  mode,
  groupState,
}: {
  state: RuleState;
  reason?: string;
  mode: GroupMode;
  groupState: RuleState;
}): { label: string; neutral: boolean } {
  if (mode === "none" && reason !== "notFound" && (state === "pass" || state === "fail")) {
    return state === "pass"
      ? { label: "Matches (counts against)", neutral: true }
      : { label: "Does not match", neutral: true };
  }
  if (mode === "any" && groupState === "pass" && state === "fail") return { label: "Does not hold", neutral: true };
  return { label: VERDICT_STATE_LABELS[state], neutral: false };
}

/** Whether a rule is complete enough to evaluate (a field, and a value when one is needed). */
export function isEvaluable({
  rule,
  assertable,
}: {
  rule: AnyRuleInput;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): boolean {
  if (!findField({ assertable, field: rule.field })) return false;
  if (!isValuelessOperator(rule.operator) && (rule.value === undefined || rule.value === "")) return false;
  return true;
}

function ruleDetail({
  outcome,
  unit,
}: {
  outcome: RuleOutcome;
  unit?: string;
}): string | undefined {
  if (outcome.state === "error") return outcome.message;
  if (outcome.state === "skipped") return "field not present";
  if (outcome.reason === "notFound") return "not found";
  if (outcome.actual === undefined) return undefined;
  return `got ${formatValue({ value: outcome.actual, unit, max: 60 })}`;
}

/**
 * Evaluate the draft set against the sample. Incomplete rules are left out
 * (no verdict yet), and a group with an incomplete member gets no verdict
 * either, since its combined result would be misleading.
 */
export function evaluateDraft({
  items,
  assertable,
  values,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  assertable: ReadonlyArray<AssertableFieldDto>;
  values: Record<string, unknown>;
}): DraftVerdicts {
  const keep: number[] = [];
  for (const [index, item] of items.entries()) {
    const complete = isGroupInput(item)
      ? item.rules.length > 0 && item.rules.every((rule) => isEvaluable({ rule, assertable }))
      : isEvaluable({ rule: item, assertable });
    if (complete) keep.push(index);
  }
  const checkable = toCheckableSet(items);
  const subset = keep.map((index) => checkable[index]!);
  const describeField = (field: string) => {
    const found = findField({ assertable, field });
    return found ? { label: found.label, unit: found.unit } : undefined;
  };
  const evaluation = evaluateAssertionSet({ set: subset, result: values, describeField });

  const keyById = new Map<string, string>();
  const groupOfRule = new Map<string, { mode: GroupMode; id: string }>();
  const unitById = new Map<string, string | undefined>();
  for (const index of keep) {
    const item = checkable[index]!;
    keyById.set(item.id, locationKey({ index }));
    if (isAssertionGroup(item)) {
      for (const [member, rule] of item.rules.entries()) {
        keyById.set(rule.id, locationKey({ index, member }));
        groupOfRule.set(rule.id, { mode: item.mode, id: item.id });
        unitById.set(rule.id, rule.jsonPath?.trim() ? undefined : describeField(rule.field)?.unit);
      }
    } else {
      unitById.set(item.id, item.jsonPath?.trim() ? undefined : describeField(item.field)?.unit);
    }
  }

  const groupStates = new Map(evaluation.groups.map((group) => [group.groupId, group.state]));
  const out = new Map<string, ItemVerdict>();
  for (const outcome of evaluation.rules) {
    const key = keyById.get(outcome.ruleId);
    if (key === undefined) continue;
    const detail = ruleDetail({ outcome, unit: unitById.get(outcome.ruleId) });
    const group = groupOfRule.get(outcome.ruleId);
    const shown = group
      ? memberVerdictLabel({
          state: outcome.state,
          ...(outcome.reason ? { reason: outcome.reason } : {}),
          mode: group.mode,
          groupState: groupStates.get(group.id) ?? "pass",
        })
      : { label: VERDICT_STATE_LABELS[outcome.state], neutral: false };
    out.set(key, {
      state: outcome.state,
      label: shown.label,
      ...(shown.neutral ? { neutral: true } : {}),
      ...(detail ? { detail } : {}),
      ...(outcome.message ? { message: outcome.message } : {}),
    });
  }
  for (const group of evaluation.groups) {
    const key = keyById.get(group.groupId);
    if (key === undefined) continue;
    out.set(key, {
      state: group.state,
      label: VERDICT_STATE_LABELS[group.state],
      ...(group.message ? { message: group.message } : {}),
    });
  }
  return { items: out, verdict: evaluation.verdict };
}
