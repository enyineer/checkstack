/**
 * Pure per-rule editing: which operators and value input a field offers,
 * when the JSONPath / match-mode controls show, and how a rule changes when
 * its field, operator, path or value changes. Fields, labels and units come
 * from the collector's result contract; operators from `operatorsForKind`,
 * worded by the shared `OPERATOR_LABELS`. See `rule-fields.logic.test.ts`.
 */
import {
  isIndefiniteJsonPath,
  isValuelessOperator,
  LENGTH_OPERATORS,
  OPERATOR_LABELS,
  operatorsForKind,
  PATTERN_OPERATORS,
  RULE_JSON_PATH_MAX,
  RULE_VALUE_MAX,
  type AssertableFieldDto,
  type RuleExpectedType,
  type RuleMatchMode,
  type RuleOperator,
} from "@checkstack/common";
import type { AnyRuleInput } from "./rule-tree.logic";

export interface OperatorOption {
  value: RuleOperator;
  label: string;
}

export function findField({
  assertable,
  field,
}: {
  assertable: ReadonlyArray<AssertableFieldDto>;
  field: string;
}): AssertableFieldDto | undefined {
  const name = field.endsWith(".$") ? field.slice(0, -2) : field;
  return assertable.find((candidate) => candidate.field === name);
}

/**
 * Operators for a rule, in menu order. A rule reading INTO a JSON / list
 * field with a JSONPath may compare the value found there in any way, so it
 * gets the full menu; a rule straight on a field gets the field kind's menu.
 * The rule's current operator is always kept in the list so a stored value
 * is never hidden.
 */
export function operatorOptions({
  field,
  jsonPath,
  current,
}: {
  field: AssertableFieldDto | undefined;
  jsonPath?: string;
  current?: RuleOperator;
}): OperatorOption[] {
  const kind = field?.kind ?? "json";
  const values = jsonPath?.trim() ? operatorsForKind("json") : operatorsForKind(kind);
  const list = current && !values.includes(current) ? [...values, current] : values;
  return list.map((value) => ({ value, label: OPERATOR_LABELS[value] }));
}

/** What input the expected value needs. */
export type ValueInputKind = "none" | "number" | "text" | "pattern" | "enum" | "boolean";

export function valueInputKind({
  field,
  operator,
  jsonPath,
}: {
  field: AssertableFieldDto | undefined;
  operator: RuleOperator;
  jsonPath?: string;
}): ValueInputKind {
  if (isValuelessOperator(operator)) return "none";
  if (LENGTH_OPERATORS.has(operator)) return "number";
  if (PATTERN_OPERATORS.has(operator)) return "pattern";
  if (jsonPath?.trim()) {
    return operator === "lessThan" ||
      operator === "lessThanOrEqual" ||
      operator === "greaterThan" ||
      operator === "greaterThanOrEqual"
      ? "number"
      : "text";
  }
  switch (field?.kind) {
    case "number":
    case "duration":
    case "bytes":
    case "percent": {
      return "number";
    }
    case "enum": {
      return field.enumLabels && Object.keys(field.enumLabels).length > 0 ? "enum" : "text";
    }
    case "boolean": {
      return "boolean";
    }
    default: {
      return "text";
    }
  }
}

/**
 * Whether the field reads into JSON, so a JSONPath input is offered. The
 * path is optional: without one the rule compares the whole value (e.g. the
 * raw body text with "contains").
 */
export function takesJsonPath(field: AssertableFieldDto | undefined): boolean {
  return field?.kind === "json" || field?.kind === "list";
}

/**
 * Whether the match-mode control shows: the JSONPath can yield several
 * values (`[*]`, `..`, a filter, a slice/union), the field is a list read
 * directly, or a match mode is already stored (never hide a stored value).
 */
export function showsMatchMode({
  field,
  rule,
}: {
  field: AssertableFieldDto | undefined;
  rule: Pick<AnyRuleInput, "jsonPath" | "match">;
}): boolean {
  if (rule.match !== undefined) return true;
  const path = rule.jsonPath?.trim();
  if (path) return isIndefiniteJsonPath(path);
  return field?.kind === "list";
}

export const MATCH_MODE_LABELS: Record<RuleMatchMode, string> = {
  every: "every value",
  any: "at least one value",
  none: "no value",
  index: "the item at index",
};

export const EXPECTED_TYPE_LABELS: Record<RuleExpectedType, string> = {
  any: "Any (200 equals \"200\")",
  string: "Text",
  number: "Number",
  boolean: "True / false",
};

/** A new rule on the first assertable field (or `field` when given). */
export function seedRule({
  assertable,
  id,
  field: fieldName,
}: {
  assertable: ReadonlyArray<AssertableFieldDto>;
  id: string;
  field?: string;
}): AnyRuleInput | undefined {
  const field = (fieldName ? findField({ assertable, field: fieldName }) : undefined) ?? assertable[0];
  if (!field) return undefined;
  const [operator] = operatorsForKind(field.kind);
  if (!operator) return undefined;
  return { id, field: field.field, operator };
}

/**
 * The rule after picking another field: the operator is kept when it fits,
 * otherwise the field's first one; path, value and match are reset.
 */
export function changeRuleField<R extends AnyRuleInput>({
  rule,
  field,
}: {
  rule: R;
  field: AssertableFieldDto;
}): R {
  const operators = operatorsForKind(field.kind);
  const operator = operators.includes(rule.operator) ? rule.operator : operators[0]!;
  const {
    jsonPath: _jsonPath,
    value: _value,
    match: _match,
    index: _index,
    legacyComparison: _legacy,
    unreadable: _unreadable,
    ...rest
  } = rule;
  return { ...rest, field: field.field, operator } as R;
}

/**
 * The rule after picking another operator (a value-less one drops the value).
 * A rule kept from before 1.0 becomes a current one: what it compares changed.
 */
export function changeRuleOperator<R extends AnyRuleInput>({
  rule,
  operator,
}: {
  rule: R;
  operator: RuleOperator;
}): R {
  const current = withCurrentComparison({ rule });
  if (isValuelessOperator(operator)) {
    const { value: _value, ...rest } = current;
    return { ...rest, operator } as R;
  }
  return { ...current, operator };
}

/**
 * The rule after editing its JSONPath: a path that can match many values
 * gets the `every` match mode by default (the validator requires one), and a
 * path that no longer can drops the match mode unless the field is a list.
 */
export function changeRuleJsonPath<R extends AnyRuleInput>({
  rule,
  jsonPath,
  field,
}: {
  rule: R;
  jsonPath: string;
  field: AssertableFieldDto | undefined;
}): R {
  const { jsonPath: _previous, legacyComparison: _legacy, ...rest } = rule;
  const base = withoutUnreadable((jsonPath === "" ? rest : { ...rest, jsonPath }) as R);
  const trimmed = jsonPath.trim();
  const many = trimmed !== "" && isIndefiniteJsonPath(trimmed);
  if (many && base.match === undefined) return { ...base, match: "every" };
  if (!many && field?.kind !== "list" && base.match !== undefined) {
    const { match: _match, index: _index, ...withoutMatch } = base;
    return withoutMatch as R;
  }
  return base;
}

/** The rule compared the 1.0 way, for a rule kept from (or broken) before 1.0. */
export function withCurrentComparison<R extends AnyRuleInput>({ rule }: { rule: R }): R {
  const { legacyComparison: _legacy, ...rest } = rule;
  return withoutUnreadable(rest as R);
}

/**
 * An edit corrects a stored rule the server could not return as it is, unless
 * one of its texts is still the cut one: that has to be entered again, or the
 * save would store the cut text.
 */
function withoutUnreadable<R extends AnyRuleInput>(rule: R): R {
  const stillCut =
    rule.jsonPath?.length === RULE_JSON_PATH_MAX ||
    (typeof rule.value === "string" && rule.value.length === RULE_VALUE_MAX);
  if (stillCut) return rule;
  const { unreadable: _unreadable, ...rest } = rule;
  return rest as R;
}

/** The rule after choosing a match mode (`index` keeps / seeds the index). */
export function changeRuleMatch<R extends AnyRuleInput>({
  rule,
  match,
}: {
  rule: R;
  match: RuleMatchMode | undefined;
}): R {
  const { match: _match, index, ...rest } = rule;
  if (match === undefined) return rest as R;
  if (match === "index") return { ...rest, match, index: index ?? 0 } as R;
  return { ...rest, match } as R;
}

/** The text an input shows for a stored value. */
export function valueToInputText(value: AnyRuleInput["value"]): string {
  if (value === undefined || value === null) return "";
  return String(value);
}

/**
 * The stored value for typed input text. Empty text stores no value (the
 * "Enter the expected value" issue then explains what is missing). A number
 * input keeps unparsable text AS TEXT so the format error can name it
 * instead of silently dropping what was typed.
 */
export function valueFromInputText({
  text,
  kind,
}: {
  text: string;
  kind: ValueInputKind;
}): AnyRuleInput["value"] {
  if (text === "") return undefined;
  if (kind === "number") {
    const trimmed = text.trim();
    const parsed = Number(trimmed);
    return trimmed !== "" && Number.isFinite(parsed) ? parsed : text;
  }
  if (kind === "boolean") return text === "true" ? true : text === "false" ? false : text;
  return text;
}

/** Set (or clear) a rule's value. */
export function withValue<R extends AnyRuleInput>({
  rule,
  value,
}: {
  rule: R;
  value: AnyRuleInput["value"];
}): R {
  const { value: _previous, ...rest } = rule;
  return withoutUnreadable((value === undefined ? rest : { ...rest, value }) as R);
}
