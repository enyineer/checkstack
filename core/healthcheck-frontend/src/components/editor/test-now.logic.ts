/**
 * Pure logic of the editor's Test now: which custom viewer each draft
 * collector entry uses, and turning a value picked in the result into a rule
 * on the right collector entry. See `test-now.logic.test.ts`.
 */
import {
  operatorsForKind,
  RuleValueSchema,
  type AssertableFieldDto,
  type RuleExpectedType,
  type RuleOperator,
} from "@checkstack/common";
import { describeRule, type CollectorDto } from "@checkstack/healthcheck-common";
import { uniqueId, type AssertionItemInput, type RuleInput } from "../rules/rule-tree.logic";

/** entry id -> viewer kind for the draft's collector entries. */
export function draftViewerKinds({
  entries,
  collectors,
}: {
  entries: ReadonlyArray<{ id: string; collectorId: string }>;
  collectors: ReadonlyArray<CollectorDto>;
}): Map<string, string> {
  const kinds = new Map<string, string>();
  for (const entry of entries) {
    const viewer = collectors.find((collector) => collector.id === entry.collectorId)?.result.viewer;
    if (viewer) kinds.set(entry.id, viewer);
  }
  return kinds;
}

/** Split `$.a.b[0]` (or `$["a b"].c`) into its first key and the JSONPath of the rest. */
export function splitPickPath(path: string): { head: string; rest?: string } | undefined {
  const match =
    /^\$\.([A-Za-z_$][\w$-]*)((?:[.[].*)?)$/.exec(path) ??
    /^\$\['([^']+)'\](.*)$/.exec(path) ??
    /^\$\["((?:[^"\\]|\\.)+)"\](.*)$/.exec(path);
  if (!match) return undefined;
  let head = match[1]!;
  if (path.startsWith('$["')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(`"${head}"`);
    } catch {
      return undefined;
    }
    if (typeof parsed !== "string") return undefined;
    head = parsed;
  }
  const rest = match[2] ?? "";
  return { head, ...(rest ? { rest: `$${rest}` } : {}) };
}

/** Longest string value a picked rule compares with `equals`; longer text is checked as "not empty". */
export const MAX_PICKED_TEXT = 200;
const NUMERIC_TEXT = /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

/**
 * Operator and "compare as" type that suit a picked value: numbers compare
 * as numbers, text as text (numeric-looking text stays lenient so a header
 * "200" still equals 200), booleans with is true / is false, null with is
 * null, lists by emptiness and objects by existence.
 */
export function suggestRuleForValue(value: unknown): {
  operator: RuleOperator;
  expectedType?: RuleExpectedType;
  withValue: boolean;
} {
  if (value === null) return { operator: "isNull", withValue: false };
  if (typeof value === "boolean") return { operator: value ? "isTrue" : "isFalse", withValue: false };
  if (typeof value === "number") return { operator: "equals", expectedType: "number", withValue: true };
  if (typeof value === "string") {
    if (value.length > MAX_PICKED_TEXT) return { operator: "isNotEmpty", withValue: false };
    return NUMERIC_TEXT.test(value)
      ? { operator: "equals", withValue: true }
      : { operator: "equals", expectedType: "string", withValue: true };
  }
  if (Array.isArray(value)) return { operator: value.length === 0 ? "isEmpty" : "isNotEmpty", withValue: false };
  return { operator: "exists", withValue: false };
}

/** Where a pick lands: the entry and the field / JSONPath it reads. */
function pickTarget({
  pick,
  entryIds,
}: {
  pick: { sectionId: string; path: string };
  entryIds: ReadonlyArray<string>;
}): { entryId: string; field: string; jsonPath?: string } | undefined {
  const separator = pick.sectionId.indexOf(":");
  if (separator > 0) {
    const entryId = pick.sectionId.slice(0, separator);
    const field = pick.sectionId.slice(separator + 1);
    if (!entryIds.includes(entryId) || !field) return undefined;
    return { entryId, field, jsonPath: pick.path };
  }
  if (!entryIds.includes(pick.sectionId)) return undefined;
  const split = splitPickPath(pick.path);
  if (!split) return undefined;
  return { entryId: pick.sectionId, field: split.head, ...(split.rest ? { jsonPath: split.rest } : {}) };
}

/**
 * The rule a pick adds. A pick in a collector's result section (id = entry
 * id) reads that field; a pick inside a captured body (`<entry>:<field>`)
 * becomes a JSONPath rule on that field. The operator and "compare as" type
 * suit the picked value (and the field's kind when it is read directly), and
 * the id is unique within the target entry's rules. Undefined for a pick
 * that is not on a draft entry.
 */
export function ruleFromPick({
  pick,
  entryIds,
  ruleId,
  itemsOf,
  assertableOf,
}: {
  pick: { sectionId: string; path: string; value: unknown; suggestedOperator?: RuleOperator };
  entryIds: ReadonlyArray<string>;
  /** Explicit id; by default a fresh id unique within the target entry's rules (`itemsOf`). */
  ruleId?: string;
  /** The target entry's current rules, for a unique id. */
  itemsOf?: (entryId: string) => ReadonlyArray<AssertionItemInput>;
  /** The target entry's assertable fields, so the operator fits the field kind. */
  assertableOf?: (entryId: string) => ReadonlyArray<AssertableFieldDto>;
}): { entryId: string; rule: RuleInput } | undefined {
  const target = pickTarget({ pick, entryIds });
  if (!target) return undefined;
  const suggestion = suggestRuleForValue(pick.value);
  let operator = suggestion.operator;
  // A rule straight on a declared field must use an operator its kind offers.
  const declared = target.jsonPath
    ? undefined
    : assertableOf?.(target.entryId).find((field) => field.field === target.field);
  if (declared) {
    const allowed = operatorsForKind(declared.kind);
    if (!allowed.includes(operator)) {
      operator = pick.suggestedOperator && allowed.includes(pick.suggestedOperator) ? pick.suggestedOperator : allowed[0]!;
    }
  }
  const value = RuleValueSchema.safeParse(pick.value);
  const keepsValue = suggestion.withValue && operator === suggestion.operator && value.success;
  const rule: RuleInput = {
    id: ruleId ?? uniqueId({ items: itemsOf?.(target.entryId) ?? [], prefix: "rule" }),
    field: target.field,
    ...(target.jsonPath ? { jsonPath: target.jsonPath } : {}),
    operator,
    ...(keepsValue ? { value: value.data } : {}),
    ...(keepsValue && suggestion.expectedType ? { expectedType: suggestion.expectedType } : {}),
    severity: "unhealthy",
  };
  return { entryId: target.entryId, rule };
}

/**
 * The sentence the pick popover suggests ("Status code is 503"), from the
 * same rule `ruleFromPick` would add. Undefined for a pick off the draft.
 */
export function describePickedRule({
  pick,
  entryIds,
  assertableOf,
}: {
  pick: { sectionId: string; path: string; value: unknown; suggestedOperator?: RuleOperator };
  entryIds: ReadonlyArray<string>;
  assertableOf: (entryId: string) => ReadonlyArray<AssertableFieldDto>;
}): string | undefined {
  const made = ruleFromPick({ pick, entryIds, ruleId: "preview", assertableOf });
  if (!made) return undefined;
  return describeRule({ rule: made.rule, assertable: assertableOf(made.entryId) });
}

/**
 * A pick from a check item's script test panel, aimed at that item. The
 * panel names its section "result" (it knows no entry id); the editor
 * re-targets it to the item so {@link ruleFromPick} adds the rule there.
 */
export function scriptTestPickForEntry<Pick extends { sectionId: string }>({
  pick,
  entryId,
}: {
  pick: Pick;
  entryId: string;
}): Pick {
  return pick.sectionId === "result" ? { ...pick, sectionId: entryId } : pick;
}
