/**
 * What the test panel shows for the last test. The server graded it with the
 * same code as a saved run, so its answer stands as it is: verdict, rules
 * (also those a check item derives from its own steps) and reason. Only a rule
 * somebody added or changed SINCE the test is graded here, on the sample, with
 * the shared evaluator; every other outcome stays the server's. A changed rule
 * that needs a part of the answer the sample does not hold (a cut body) is not
 * guessed: it asks for a new test. See `live-test.logic.test.ts` and, for the
 * comparison with a real run, `scripts/test-now-verdict.test.ts`.
 */
import {
  evaluateAssertionSet,
  isAssertionGroup,
  type AssertableFieldDto,
  type ResultEnvelope,
  type ResultGroupOutcome,
  type ResultRuleOutcome,
  type ResultVerdict,
  type RuleOutcome,
  RESULT_VERDICT_WORD,
} from "@checkstack/common";
import { isDeepEqual } from "@checkstack/ui";
import {
  captureSectionId,
  collectorSectionId,
  decidingRules,
  gradeCheckItem,
  verdictOfOutcomes,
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
  /** The rules the item had when the test ran; absent when the item is newer than the test. */
  tested?: ReadonlyArray<AssertionItemInput>;
  /** The type's default rules, when an item without rules is graded by them. */
  defaultRules?: ReadonlyArray<AssertionItemInput>;
}

export interface LiveTestOutcome {
  /** The server's result, with the outcomes of rules changed since. */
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
  /** Changed rules the sample cannot answer (they read a cut body): only a new test can. */
  unchecked: number;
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

/** Whether a draft rule or group is complete (an incomplete rule has no verdict yet; neither has its group). */
function isComplete({
  input,
  assertable,
}: {
  input: AssertionItemInput;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): boolean {
  return isGroupInput(input)
    ? input.rules.length > 0 && input.rules.every((rule) => isEvaluable({ rule, assertable }))
    : isEvaluable({ rule: input, assertable });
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

/** Top-level outcomes of a result: single rules and groups (a group counts once, by its own verdict). */
function topLevelOf({
  rules,
  groups,
}: {
  rules: ReadonlyArray<ResultRuleOutcome>;
  groups: ReadonlyArray<ResultGroupOutcome>;
}): Array<{ id: string; state: ResultRuleOutcome["state"]; severity?: ResultRuleOutcome["severity"]; message?: string }> {
  return [
    ...rules.filter((rule) => !rule.groupId).map(({ ruleId, ...rule }) => ({ id: ruleId, ...rule })),
    ...groups.map(({ groupId, ...group }) => ({ id: groupId, ...group })),
  ];
}

/** Fields of an item whose captured body the sample holds only in part. */
function cutFieldsOf({ result, entryId }: { result: ResultEnvelope; entryId: string }): ReadonlySet<string> {
  const prefix = captureSectionId({ entryId, field: "" });
  return new Set(
    result.sections.flatMap((section) =>
      section.kind === "body" && section.id.startsWith(prefix) && (section.binary || section.truncatedAt !== undefined)
        ? [section.id.slice(prefix.length)]
        : [],
    ),
  );
}

interface ItemOutcomes {
  rules: ResultRuleOutcome[];
  groups: ResultGroupOutcome[];
  unchecked: number;
}

/** The outcomes of one item's current rules: the server's where nothing changed, else graded on the sample. */
function outcomesOfItem({ result, item }: { result: ResultEnvelope; item: LiveTestItem }): ItemOutcomes {
  const served = {
    rules: (result.rules ?? []).filter((rule) => rule.itemId === item.entryId),
    groups: (result.groups ?? []).filter((group) => group.itemId === item.entryId),
  };
  if (item.tested && isDeepEqual(item.tested, item.assertions)) return { ...served, unchecked: 0 };

  // A step's own checks do not depend on the written rules: the server's word stands.
  const out: ItemOutcomes = {
    rules: served.rules.filter((rule) => rule.derived),
    groups: served.groups.filter((group) => group.derived),
    unchecked: 0,
  };
  const values = sampleValuesFor({ result, entryId: item.entryId });
  if (!values) return out;
  const { rules: written } = decidingRules({
    written: item.assertions,
    derived: [],
    defaults: item.defaultRules ?? [],
    defaultRulesWhenUnruled: item.defaultRules !== undefined,
  });
  const cut = cutFieldsOf({ result, entryId: item.entryId });
  const checkableItems = toCheckableSet(written);
  for (const [index, input] of written.entries()) {
    const unchanged = item.tested?.some((before) => isDeepEqual(before, input)) ?? false;
    if (unchanged) {
      const rules = served.rules.filter((rule) => !rule.derived && (rule.groupId ?? rule.ruleId) === input.id);
      if (rules.length > 0) {
        out.rules.push(...rules);
        out.groups.push(...served.groups.filter((group) => !group.derived && group.groupId === input.id));
        continue;
      }
    }
    const checkable = checkableItems[index];
    if (!checkable || !isComplete({ input, assertable: item.assertable })) continue;
    const members: ReadonlyArray<{ id: string; field: string } & SourceRule> = isAssertionGroup(checkable)
      ? // A member has no severity of its own: its group's is on the group.
        checkable.rules
      : [checkable];
    if (members.some((rule) => cut.has(rule.field))) {
      out.unchecked += 1;
      continue;
    }
    const evaluation = evaluateAssertionSet({
      set: [checkable],
      result: values,
      describeField: (field) => {
        const found = item.assertable.find((candidate) => candidate.field === field);
        return found ? { label: found.label, ...(found.unit ? { unit: found.unit } : {}) } : undefined;
      },
    });
    for (const outcome of evaluation.rules) {
      const source = members.find((rule) => rule.id === outcome.ruleId);
      out.rules.push(toRuleOutcome({ outcome, source, result, item }));
    }
    out.groups.push(...evaluation.groups.map((group) => ({ ...group, itemId: item.entryId })));
  }
  return out;
}

/** The last test's result with the current rules. */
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
      unchecked: 0,
    };
  }
  const labelOf = (entryId: string) => items.find((item) => item.entryId === entryId)?.label;
  // Every item the server reports as failed failed this run, also one the
  // draft no longer lists.
  const failedItems = (result.itemErrors ?? []).map(({ itemId, itemLabel, message }) => ({
    entryId: itemId,
    label: itemLabel ?? labelOf(itemId) ?? "A check item",
    message,
  }));
  const serverOutcome = failedItems[0] ? `${failedItems[0].label} failed: ${failedItems[0].message}` : "Check completed";
  // Nothing changed since the test: the server's answer, untouched.
  const itemIds = new Set(items.map((item) => item.entryId));
  const sameItems =
    items.every((item) => item.tested && isDeepEqual(item.tested, item.assertions)) &&
    [...(result.rules ?? []), ...(result.itemErrors ?? [])].every(({ itemId }) => itemId === undefined || itemIds.has(itemId));
  if (sameItems) {
    return {
      envelope: result,
      serverOutcome,
      ran,
      failedItems,
      ...countOutcomes({ rules: result.rules ?? [], groups: result.groups ?? [] }),
      unchecked: 0,
    };
  }

  const rules: ResultRuleOutcome[] = [];
  const groups: ResultGroupOutcome[] = [];
  const failures: Array<{ id: string; verdict: ResultVerdict; message: string }> = failedItems.map(({ message }) => ({
    id: "",
    verdict: "failed",
    message,
  }));
  let verdict: ResultVerdict = failedItems.length > 0 ? "failed" : "passed";
  let unchecked = 0;
  for (const item of items) {
    // The ONE item grading, shared with the run executor: an item that could
    // not complete fails with its own why; its rules are not graded.
    const grade = gradeCheckItem({
      collectorError: failedItems.find((failed) => failed.entryId === item.entryId)?.message,
      gradeRules: () => {
        const outcomes = outcomesOfItem({ result, item });
        return { verdict: verdictOfOutcomes({ outcomes: topLevelOf(outcomes) }), outcomes };
      },
    });
    const itemVerdict = toResultVerdict(grade.verdict);
    if (SEVERITY_RANK[itemVerdict] > SEVERITY_RANK[verdict]) verdict = itemVerdict;
    if (!grade.rules) continue;
    const { outcomes } = grade.rules;
    rules.push(...outcomes.rules);
    groups.push(...outcomes.groups);
    unchecked += outcomes.unchecked;
    for (const { id, state, severity, message } of topLevelOf(outcomes)) {
      if (state !== "fail" && state !== "error") continue;
      failures.push({
        id,
        verdict: severity === "degraded" ? "degraded" : "failed",
        message: message ?? RESULT_VERDICT_WORD.failed,
      });
    }
  }
  const deciding = failures.filter((failure) => failure.verdict === verdict);
  const decidedBy = deciding.flatMap(({ id }) => (id ? [id] : []));
  const { rules: _rules, groups: _groups, decidedBy: _decided, ...rest } = result;
  return {
    envelope: {
      ...rest,
      verdict,
      summary:
        deciding[0]?.message ??
        (rules.length > 0 ? "All rules pass on this sample" : "Completed. No rules yet: pick a value to add one."),
      ...(rules.length > 0 ? { rules } : {}),
      ...(groups.length > 0 ? { groups } : {}),
      ...(decidedBy.length > 0 ? { decidedBy } : {}),
    },
    serverOutcome,
    ran,
    failedItems,
    ...countOutcomes({ rules, groups }),
    unchecked,
  };
}

/** How many top-level rules and groups failed and passed. */
function countOutcomes({ rules, groups }: Pick<ItemOutcomes, "rules" | "groups">): { failing: number; passing: number } {
  const topLevel = topLevelOf({ rules, groups });
  return {
    failing: topLevel.filter(({ state }) => state === "fail" || state === "error").length,
    passing: topLevel.filter(({ state }) => state === "pass").length,
  };
}

/** A sentence from a message that may already end in a full stop. */
function sentence(text: string): string {
  return `${text.trimEnd().replace(/\.$/, "")}.`;
}

/** The footer line about the last test ("Last test: 1 rule fails on its sample."). */
export function describeLastTest({ outcome, stale }: { outcome: LiveTestOutcome; stale: boolean }): string {
  const line = (text: string) =>
    stale ? `Last test: ${sentence(text)} You changed the check since then.` : `Last test: ${sentence(text)}`;
  if (!outcome.ran) return line("the check could not run");
  const failedItem = outcome.failedItems[0];
  if (failedItem) return line(`${failedItem.label} failed: ${failedItem.message}`);
  if (outcome.failing > 0) return line(`${failingRules(outcome.failing)} on its sample`);
  // A failure no rule explains is still a failure.
  if (outcome.envelope.verdict !== "passed") return line(outcome.envelope.summary);
  if (outcome.unchecked > 0) return line("test again to check the rules you changed");
  if (outcome.passing > 0) return line("every rule passes on its sample");
  return line("the check completed");
}

function failingRules(failing: number): string {
  return failing === 1 ? "1 rule fails" : `${failing} rules fail`;
}
