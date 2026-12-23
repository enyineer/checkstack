/**
 * The test panel's ONE verdict: the CURRENT rules evaluated against the last
 * test's sample with the shared evaluator from `@checkstack/common` (the same
 * engine the run executor and the rule editor's live chips use). The server's
 * own outcome (the rules as they were when the test ran) is replaced, so the
 * panel header, its rule list and the footer can never disagree with the
 * rule editor. What the server reported about the probe itself is kept apart
 * ("Request completed"). See `live-test.logic.test.ts`.
 */
import {
  evaluateAssertionSet,
  isAssertionGroup,
  type AssertableFieldDto,
  type AssertionItem,
  type ResultEnvelope,
  type ResultGroupOutcome,
  type ResultRuleOutcome,
  type ResultVerdict,
  type RuleOutcome,
  RESULT_VERDICT_WORD,
} from "@checkstack/common";
import {
  captureSectionId,
  collectorSectionId,
  gradeCheckItem,
  type CheckItemVerdict,
} from "@checkstack/healthcheck-common";
import { isEvaluable } from "../rules/rule-verdict.logic";
import { toCheckableSet } from "../rules/rule-issues.logic";
import { isGroupInput, type AssertionItemInput } from "../rules/rule-tree.logic";
import { sampleValuesFor } from "./test-panel.logic";

/** One check item of the draft, with its current rules. */
export interface LiveTestItem {
  entryId: string;
  label: string;
  assertions: ReadonlyArray<AssertionItemInput>;
  assertable: ReadonlyArray<AssertableFieldDto>;
}

export interface LiveTestOutcome {
  /** The result with its verdict, rules and groups from the CURRENT rules. */
  envelope: ResultEnvelope;
  /** What the server reported about running the check ("Check completed"). */
  serverOutcome: string;
  /** Whether the check itself ran; when it did not, rules do not apply. */
  ran: boolean;
  /**
   * Check items that could not complete (a script returned `success: false`,
   * threw or did not compile): each fails the test with its own why, graded
   * by the SAME `gradeCheckItem` as a real run.
   */
  failedItems: ReadonlyArray<{ entryId: string; label: string; message: string }>;
  /** Failing / passing top-level rules and groups. */
  failing: number;
  passing: number;
}

const ACTUAL_MAX = 200;

/** What a result row needs from the configured rule (a group member has no severity). */
interface SourceRule {
  match?: ResultRuleOutcome["match"];
  index?: number;
  severity?: ResultRuleOutcome["severity"];
}

function actualText(actual: unknown): string | undefined {
  if (actual === undefined) return undefined;
  const text = typeof actual === "string" ? actual : JSON.stringify(actual);
  return text.length > ACTUAL_MAX ? `${text.slice(0, ACTUAL_MAX)}...` : text;
}

function toRuleOutcome({
  outcome,
  source,
  result,
  item,
}: {
  outcome: RuleOutcome;
  /** The rule as configured (match, index, top-level severity). */
  source: SourceRule | undefined;
  result: ResultEnvelope;
  item: LiveTestItem;
}): ResultRuleOutcome {
  const field = outcome.field.endsWith(".$") ? outcome.field.slice(0, -2) : outcome.field;
  const captured = captureSectionId({ entryId: item.entryId, field });
  const location = outcome.jsonPath
    ? result.sections.some((section) => section.id === captured)
      ? { sectionId: captured, path: outcome.actualPath ?? outcome.jsonPath }
      : undefined
    : { sectionId: collectorSectionId(item.entryId), path: `$.${field}` };
  const declared = item.assertable.find((candidate) => candidate.field === field);
  const actual = actualText(outcome.actual);
  return {
    ruleId: outcome.ruleId,
    ...(outcome.groupId ? { groupId: outcome.groupId } : {}),
    field,
    ...(outcome.jsonPath ? { jsonPath: outcome.jsonPath } : {}),
    operator: outcome.operator,
    ...(outcome.value === undefined ? {} : { value: outcome.value }),
    state: outcome.state,
    ...(outcome.reason ? { reason: outcome.reason } : {}),
    ...(actual === undefined ? {} : { actual }),
    ...(outcome.actualType ? { actualType: outcome.actualType } : {}),
    ...(location ? { location } : {}),
    ...(outcome.message ? { message: outcome.message } : {}),
    ...(declared?.label ? { label: declared.label } : {}),
    ...(declared?.unit && !outcome.jsonPath ? { unit: declared.unit } : {}),
    ...(source?.match ? { match: source.match } : {}),
    ...(source?.index === undefined ? {} : { index: source.index }),
    itemId: item.entryId,
    itemLabel: item.label,
    ...(source?.severity ? { severity: source.severity } : {}),
  };
}

/** The complete items of a draft set (an incomplete rule has no verdict yet; neither has its group). */
function completeItems({
  assertions,
  assertable,
}: {
  assertions: ReadonlyArray<AssertionItemInput>;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): AssertionItem[] {
  const checkable = toCheckableSet(assertions);
  return checkable.filter((_item, index) => {
    const input = assertions[index]!;
    return isGroupInput(input)
      ? input.rules.length > 0 && input.rules.every((rule) => isEvaluable({ rule, assertable }))
      : isEvaluable({ rule: input, assertable });
  });
}

const SEVERITY_RANK: Record<ResultVerdict, number> = {
  passed: 0,
  degraded: 1,
  failed: 2,
  transportFailure: 3,
  error: 4,
};

function toResultVerdict(verdict: CheckItemVerdict): ResultVerdict {
  if (verdict === "healthy") return "passed";
  return verdict === "degraded" ? "degraded" : "failed";
}

/** Re-grade the last test's sample with the current rules. */
export function liveTestOutcome({
  result,
  items,
}: {
  result: ResultEnvelope;
  items: ReadonlyArray<LiveTestItem>;
}): LiveTestOutcome {
  const ran = result.verdict !== "transportFailure" && result.verdict !== "error";
  if (!ran) {
    return {
      envelope: result,
      serverOutcome: `Could not run: ${result.summary}`,
      ran,
      failedItems: [],
      failing: 0,
      passing: 0,
    };
  }
  const rules: ResultRuleOutcome[] = [];
  const groups: ResultGroupOutcome[] = [];
  const decidedBy: string[] = [];
  let verdict: ResultVerdict = "passed";
  let firstFailure: string | undefined;
  const failedItems: Array<{ entryId: string; label: string; message: string }> = [];
  const itemErrorOf = (entryId: string) => result.itemErrors?.find((entry) => entry.itemId === entryId)?.message;
  // An item the server reports as failed but the draft no longer lists still
  // failed the run that produced this sample.
  for (const error of result.itemErrors ?? []) {
    if (items.some((item) => item.entryId === error.itemId)) continue;
    failedItems.push({ entryId: error.itemId, label: error.itemLabel ?? error.itemId, message: error.message });
    verdict = "failed";
    firstFailure ??= error.message;
  }
  for (const item of items) {
    // The ONE item grading, shared with the run executor: an item that could
    // not complete fails with its own why; its rules are not graded.
    const grade = gradeCheckItem({
      collectorError: itemErrorOf(item.entryId),
      gradeRules: () => {
        const values = sampleValuesFor({ result, entryId: item.entryId });
        if (!values) return { verdict: "healthy" as const, graded: undefined };
        const set = completeItems({ assertions: item.assertions, assertable: item.assertable });
        const evaluation = evaluateAssertionSet({
          set,
          result: values,
          describeField: (field) => {
            const found = item.assertable.find((candidate) => candidate.field === field);
            return found ? { label: found.label, ...(found.unit ? { unit: found.unit } : {}) } : undefined;
          },
        });
        return {
          verdict: evaluation.verdict,
          ...(evaluation.summary ? { failureMessage: evaluation.summary } : {}),
          graded: { set, evaluation },
        };
      },
    });
    const itemVerdict = toResultVerdict(grade.verdict);
    if (SEVERITY_RANK[itemVerdict] > SEVERITY_RANK[verdict]) verdict = itemVerdict;
    if (!grade.rules) {
      const message = grade.failureMessage ?? RESULT_VERDICT_WORD.transportFailure;
      failedItems.push({ entryId: item.entryId, label: item.label, message });
      firstFailure ??= message;
      continue;
    }
    if (!grade.rules.graded) continue;
    const { set, evaluation } = grade.rules.graded;
    const sourceById = new Map<string, SourceRule>();
    for (const entry of set) {
      if (!isAssertionGroup(entry)) {
        sourceById.set(entry.id, entry);
        continue;
      }
      // Group members: match and index, but the group's severity is on the group.
      for (const { match, index, id } of entry.rules) {
        sourceById.set(id, { ...(match ? { match } : {}), ...(index === undefined ? {} : { index }) });
      }
    }
    for (const outcome of evaluation.rules) {
      rules.push(toRuleOutcome({ outcome, source: sourceById.get(outcome.ruleId), result, item }));
    }
    for (const group of evaluation.groups) groups.push({ ...group, itemId: item.entryId });
    decidedBy.push(...evaluation.decidedBy);
    if (!firstFailure && evaluation.summary) firstFailure = evaluation.summary;
  }
  // Count top-level items (a group counts once, by its own verdict).
  const topLevel = [...rules.filter((rule) => !rule.groupId), ...groups];
  const failing = topLevel.filter((item) => item.state === "fail" || item.state === "error").length;
  const passing = topLevel.filter((item) => item.state === "pass").length;
  const { rules: _rules, groups: _groups, decidedBy: _decided, ...rest } = result;
  return {
    envelope: {
      ...rest,
      verdict,
      summary:
        firstFailure ?? (rules.length > 0 ? "All rules pass on this sample" : "Completed. No rules yet: pick a value to add one."),
      ...(rules.length > 0 ? { rules } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ...(decidedBy.length > 0 ? { decidedBy } : {}),
    },
    serverOutcome:
      failedItems.length > 0 ? `${failedItems[0]!.label} failed: ${failedItems[0]!.message}` : "Check completed",
    ran,
    failedItems,
    failing,
    passing,
  };
}

/** The footer line about the last test ("Last test: 1 rule fails on its sample."). */
export function describeLastTest({ outcome, stale }: { outcome: LiveTestOutcome; stale: boolean }): string {
  const tail = stale ? " (sample from before your latest changes)" : "";
  if (!outcome.ran) return `Last test: the check could not run${tail}.`;
  const failedItem = outcome.failedItems[0];
  if (failedItem) return `Last test: ${failedItem.label} failed: ${failedItem.message}${tail}.`;
  if (outcome.failing > 0) {
    return `Last test: ${outcome.failing} rule${outcome.failing === 1 ? "" : "s"} fail${outcome.failing === 1 ? "s" : ""} on its sample${tail}.`;
  }
  if (outcome.passing > 0) return `Last test: every rule passes on its sample${tail}.`;
  return `Last test: the check completed${tail}.`;
}
