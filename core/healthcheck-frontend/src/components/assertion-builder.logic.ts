/**
 * Pure logic for the assertion builder (model v2, DOM-free): fields come from
 * the collector's result contract (`collector.result.assertable`), operators
 * from `operatorsForKind` worded by the shared `OPERATOR_LABELS`, and a draft
 * rule is checked by the same `validateAssertionSet` the backend runs on
 * save. Groups are kept as they are (shown read-only, never dropped). See
 * `assertion-builder.logic.test.ts`.
 */

import {
  AssertionRuleSchema,
  LENGTH_OPERATORS,
  OPERATOR_LABELS,
  isValuelessOperator,
  operatorsForKind,
  validateAssertionSet,
  type AssertableFieldDto,
  type AssertionSetInputSchema,
  type AssertionRuleInputSchema,
  type AssertionGroupInputSchema,
  type GroupMode,
  type RuleOperator,
} from "@checkstack/common";
import { computeAssertionKey } from "@checkstack/healthcheck-common";
import type { z } from "zod";

/** One authored item (rule or group) of a collector's assertion set. */
export type AssertionItemInput = z.infer<typeof AssertionSetInputSchema>[number];
export type RuleInput = z.infer<typeof AssertionRuleInputSchema>;
export type GroupInput = z.infer<typeof AssertionGroupInputSchema>;

export function isGroupInput(item: AssertionItemInput): item is GroupInput {
  return "kind" in item && item.kind === "group";
}

/**
 * Stable React key of an item: its rule/group id. A legacy rule stored
 * without an id (its id is derived on save) falls back to its position.
 */
export function itemKey({ item, index }: { item: AssertionItemInput; index: number }): string {
  return item.id ?? `position-${index}`;
}

/** A fresh rule id not used by any item or group member. */
export function nextRuleId({ items }: { items: ReadonlyArray<AssertionItemInput> }): string {
  const used = new Set<string>();
  for (const item of items) {
    if (item.id) used.add(item.id);
    if (isGroupInput(item)) for (const rule of item.rules) if (rule.id) used.add(rule.id);
  }
  let n = items.length + 1;
  while (used.has(`rule-${n}`)) n += 1;
  return `rule-${n}`;
}

export interface OperatorOption {
  value: RuleOperator;
  label: string;
}

/** Operator options for a field, worded as a sentence ("is less than"). */
export function operatorOptionsForField({ field }: { field: AssertableFieldDto }): OperatorOption[] {
  return operatorsForKind(field.kind).map((value) => ({ value, label: OPERATOR_LABELS[value] }));
}

export function findField({
  assertable,
  field,
}: {
  assertable: ReadonlyArray<AssertableFieldDto>;
  field: string;
}): AssertableFieldDto | undefined {
  return assertable.find((candidate) => candidate.field === field);
}

/** What input the expected value needs. */
export type ValueInputKind = "none" | "number" | "text" | "enum" | "boolean";

export function valueInputKind({
  field,
  operator,
}: {
  field: AssertableFieldDto | undefined;
  operator: RuleOperator;
}): ValueInputKind {
  if (isValuelessOperator(operator)) return "none";
  if (LENGTH_OPERATORS.has(operator)) return "number";
  switch (field?.kind) {
    case "number":
    case "duration":
    case "bytes":
    case "percent": {
      return "number";
    }
    case "enum": {
      return field.enumLabels ? "enum" : "text";
    }
    case "boolean": {
      return "boolean";
    }
    default: {
      return "text";
    }
  }
}

/** Whether a field reads into JSON (a JSONPath input is offered). */
export function takesJsonPath(field: AssertableFieldDto | undefined): boolean {
  return field?.kind === "json";
}

/** A new rule on the first assertable field. */
export function seedRule({
  assertable,
  items,
}: {
  assertable: ReadonlyArray<AssertableFieldDto>;
  items: ReadonlyArray<AssertionItemInput>;
}): RuleInput | undefined {
  const field = assertable[0];
  if (!field) return undefined;
  const [operator] = operatorsForKind(field.kind);
  if (!operator) return undefined;
  return { id: nextRuleId({ items }), field: field.field, operator, severity: "unhealthy", optional: false };
}

/** The rule after picking another field: the first operator that fits it. */
export function changeRuleField({
  rule,
  field,
}: {
  rule: RuleInput;
  field: AssertableFieldDto;
}): RuleInput {
  const operators = operatorsForKind(field.kind);
  const operator = operators.includes(rule.operator) ? rule.operator : operators[0]!;
  const { jsonPath: _jsonPath, value: _value, ...rest } = rule;
  return { ...rest, field: field.field, operator };
}

/** The rule after picking another operator (a value-less one drops the value). */
export function changeRuleOperator({
  rule,
  operator,
}: {
  rule: RuleInput;
  operator: RuleOperator;
}): RuleInput {
  if (isValuelessOperator(operator)) {
    const { value: _value, ...rest } = rule;
    return { ...rest, operator };
  }
  return { ...rule, operator };
}

/**
 * Why a draft rule cannot be saved, or `undefined` when it is complete. Uses
 * the same `validateAssertionSet` the backend applies on save.
 */
export function validateRuleDraft({
  rule,
  assertable,
}: {
  rule: RuleInput;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): string | undefined {
  const field = findField({ assertable, field: rule.field });
  if (!field) return "Pick a field to check";
  if (!operatorsForKind(field.kind).includes(rule.operator)) return "Pick a condition";
  if (takesJsonPath(field) && !rule.jsonPath?.trim()) {
    return "Enter a JSONPath expression, e.g. $.status";
  }
  if (!isValuelessOperator(rule.operator) && (rule.value === undefined || rule.value === "")) {
    return "Enter a value to compare against";
  }
  const parsed = AssertionRuleSchema.safeParse({ ...rule, id: rule.id ?? "draft" });
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "This condition is incomplete";
  const [issue] = validateAssertionSet({ set: [parsed.data], assertable });
  return issue?.message;
}

/** Indexes of top-level rules that duplicate an EARLIER rule's identity. */
export function duplicateRuleIndexes({
  items,
}: {
  items: ReadonlyArray<AssertionItemInput>;
}): Set<number> {
  const seen = new Set<string>();
  const duplicates = new Set<number>();
  for (const [index, item] of items.entries()) {
    if (isGroupInput(item)) continue;
    const key = computeAssertionKey({ assertion: item });
    if (seen.has(key)) duplicates.add(index);
    seen.add(key);
  }
  return duplicates;
}

/** Are all editable rules complete? Groups are kept as stored. */
export function assertionsAreValid({
  items,
  assertable,
}: {
  items: ReadonlyArray<AssertionItemInput>;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): boolean {
  return items.every(
    (item) => isGroupInput(item) || validateRuleDraft({ rule: item, assertable }) === undefined,
  );
}

const GROUP_MODE_LABEL: Record<GroupMode, string> = {
  all: "All of",
  any: "Any of",
  none: "None of",
};

function valueText(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

/** One rule as a sentence: "Status code is 200", "Body at $.ok is true". */
export function ruleSentence({
  rule,
  assertable,
}: {
  rule: Pick<RuleInput, "field" | "jsonPath" | "operator" | "value">;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): string {
  const field = findField({ assertable, field: rule.field });
  const subject = `${field?.label ?? rule.field}${rule.jsonPath ? ` at ${rule.jsonPath}` : ""}`;
  const value =
    rule.value === undefined || isValuelessOperator(rule.operator)
      ? ""
      : ` ${valueText(rule.value)}${field?.unit ? ` ${field.unit}` : ""}`;
  return `${subject} ${OPERATOR_LABELS[rule.operator]}${value}`;
}

/** A read-only group as one line: "All of: A; B". */
export function groupSummary({
  group,
  assertable,
}: {
  group: GroupInput;
  assertable: ReadonlyArray<AssertableFieldDto>;
}): { heading: string; rules: string[] } {
  return {
    heading: `${group.label ? `${group.label}: ` : ""}${GROUP_MODE_LABEL[group.mode]}`,
    rules: group.rules.map((rule) => ruleSentence({ rule, assertable })),
  };
}
