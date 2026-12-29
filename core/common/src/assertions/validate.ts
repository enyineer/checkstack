/**
 * Save-time validation of an assertion set. Run on every write path (editor
 * save, API create/update, `validateConfiguration`, the AI propose dry run and
 * GitOps) so a rule that cannot work is rejected with a fix, every issue at
 * once, instead of silently failing at run time.
 */
import {
  type AssertionSet,
  type GroupMemberRule,
  isAssertionGroup,
  isNumericOperator,
  isValuelessOperator,
  LENGTH_OPERATORS,
  MAX_RULES_PER_SET,
  PATTERN_OPERATORS,
  RULE_FIELD_MAX,
  RULE_JSON_PATH_MAX,
  RULE_VALUE_MAX,
} from "./model";
import { countLabel } from "../count-label";
import { checkJsonPathSyntax, isIndefiniteJsonPath } from "./json-path";
import { checkRulePattern } from "./safe-pattern";
import { operatorsForKind, type AssertableFieldDto } from "./collector-result";

export interface AssertionIssue {
  /** Path relative to the assertion set, e.g. `[2, "rules", 0, "value"]`. */
  path: Array<string | number>;
  message: string;
}

const NUMERIC_TEXT = /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

function isNumberLike(value: unknown): boolean {
  return (
    (typeof value === "number" && Number.isFinite(value)) ||
    (typeof value === "string" && NUMERIC_TEXT.test(value))
  );
}

function validateRule({
  rule,
  path,
  assertable,
}: {
  rule: GroupMemberRule;
  path: Array<string | number>;
  assertable?: ReadonlyArray<AssertableFieldDto>;
}): AssertionIssue[] {
  if (rule.unreadable) {
    return [{ path: [...path, "operator"], message: `Correct or remove this rule: ${rule.unreadable}.` }];
  }
  // A rule kept from before 1.0 runs as it always did; only a number that is no
  // number (typed in the editor) can make it useless.
  if (rule.legacyComparison) {
    return (isNumericOperator(rule.operator) || LENGTH_OPERATORS.has(rule.operator)) &&
      !isNumberLike(rule.value)
      ? [
          {
            path: [...path, "value"],
            message: `${JSON.stringify(rule.value ?? "")} is not a number; enter a number.`,
          },
        ]
      : [];
  }
  const issues: AssertionIssue[] = [];
  const field = rule.field.endsWith(".$") ? rule.field.slice(0, -2) : rule.field;
  const declared = assertable?.find((entry) => entry.field === field);
  const jsonPath = rule.jsonPath?.trim();

  if (field === "") {
    issues.push({ path: [...path, "field"], message: "Choose the field this rule reads." });
  }
  for (const { key, text, max } of [
    { key: "field", text: rule.field, max: RULE_FIELD_MAX },
    { key: "jsonPath", text: rule.jsonPath, max: RULE_JSON_PATH_MAX },
    { key: "value", text: rule.value, max: RULE_VALUE_MAX },
  ]) {
    if (typeof text === "string" && text.length > max) {
      issues.push({
        path: [...path, key],
        message: `This text has ${countLabel({ count: text.length, singular: "character" })}; the most is ${max}.`,
      });
    }
  }

  if (assertable && !declared && field !== "") {
    const jsonFields = assertable.filter((entry) => entry.kind === "json");
    const jsonHint =
      jsonFields.length > 0
        ? ` To read inside a JSON field, use field "${jsonFields[0]?.field}" with a jsonPath.`
        : "";
    issues.push({
      path: [...path, "field"],
      message: `"${field}" is not a field this check item reports. Use one of: ${
        assertable.map((entry) => entry.field).join(", ") || "(none)"
      }.${jsonHint}`,
    });
  }
  // A rule straight on a declared field (no JSONPath) must use an operator
  // that fits the field's kind, the same menu the editor offers.
  if (declared && !jsonPath) {
    const allowed = operatorsForKind(declared.kind);
    if (!allowed.includes(rule.operator)) {
      issues.push({
        path: [...path, "operator"],
        message: `"${rule.operator}" does not fit ${declared.label} (${declared.kind}). Use one of: ${allowed.join(", ")}.`,
      });
    }
  }
  if (jsonPath) {
    const problem = checkJsonPathSyntax(jsonPath);
    if (problem) issues.push({ path: [...path, "jsonPath"], message: problem });
    if (declared && declared.kind !== "json" && declared.kind !== "list") {
      issues.push({
        path: [...path, "jsonPath"],
        message: `"${declared.label}" is not JSON; remove the JSONPath or pick a JSON field.`,
      });
    }
    if (!problem && isIndefiniteJsonPath(jsonPath) && rule.match === undefined) {
      issues.push({
        path: [...path, "match"],
        message: `${jsonPath} can match several values. Choose every, any, none or an index.`,
      });
    }
  }

  if (rule.match === "index" && rule.index === undefined) {
    issues.push({
      path: [...path, "index"],
      message: "Enter the item index for match: index (0 is the first item).",
    });
  }

  if (isValuelessOperator(rule.operator)) return issues;

  if (rule.value === undefined) {
    issues.push({
      path: [...path, "value"],
      message: "Enter the expected value.",
    });
    return issues;
  }

  if (PATTERN_OPERATORS.has(rule.operator)) {
    const problem = checkRulePattern(String(rule.value));
    if (problem) issues.push({ path: [...path, "value"], message: problem });
  }
  if (
    (isNumericOperator(rule.operator) || LENGTH_OPERATORS.has(rule.operator)) &&
    !isNumberLike(rule.value)
  ) {
    issues.push({
      path: [...path, "value"],
      message: `${JSON.stringify(rule.value)} is not a number; enter a number.`,
    });
  }
  if (isNumericOperator(rule.operator) && rule.expectedType !== "any" && rule.expectedType !== "number") {
    issues.push({
      path: [...path, "expectedType"],
      message: `Comparing with "${rule.operator}" needs a number; set the type to number.`,
    });
  }
  if (rule.expectedType === "number" && rule.operator === "equals" && !isNumberLike(rule.value)) {
    issues.push({
      path: [...path, "value"],
      message: `${JSON.stringify(rule.value)} is not a number; enter a number or change the type.`,
    });
  }
  if (
    rule.expectedType === "boolean" &&
    typeof rule.value !== "boolean" &&
    rule.value !== "true" &&
    rule.value !== "false"
  ) {
    issues.push({
      path: [...path, "value"],
      message: "Enter true or false.",
    });
  }
  return issues;
}

/**
 * Validate a stored assertion set. Pass the collector's assertable fields to
 * also check that every rule reads a declared field.
 */
export function validateAssertionSet({
  set,
  assertable,
}: {
  set: AssertionSet;
  assertable?: ReadonlyArray<AssertableFieldDto>;
}): AssertionIssue[] {
  const issues: AssertionIssue[] = [];
  // Rules kept from before 1.0 do not count: 0.x had no limit.
  const current = set.filter((item) => isAssertionGroup(item) || !item.legacyComparison);
  if (current.length > MAX_RULES_PER_SET) {
    issues.push({
      path: [],
      message: `This check item has ${countLabel({ count: current.length, singular: "rule" })}; the most is ${MAX_RULES_PER_SET}.`,
    });
  }
  const seen = new Set<string>();
  const checkId = (id: string, path: Array<string | number>) => {
    if (seen.has(id)) {
      issues.push({ path: [...path, "id"], message: `Duplicate rule id "${id}".` });
    }
    seen.add(id);
  };
  for (const [index, item] of set.entries()) {
    if (isAssertionGroup(item)) {
      checkId(item.id, [index]);
      for (const [memberIndex, rule] of item.rules.entries()) {
        const path = [index, "rules", memberIndex];
        checkId(rule.id, path);
        issues.push(...validateRule({ rule, path, assertable }));
      }
      continue;
    }
    checkId(item.id, [index]);
    issues.push(...validateRule({ rule: item, path: [index], assertable }));
  }
  return issues;
}
