/**
 * The assertion engine: grades a collector result against an assertion set.
 *
 * Evaluate everything, report everything, decide once:
 * - every rule gets an outcome: `pass`, `fail`, `skipped` (an optional rule
 *   whose field is not present) or `error` (the RULE is broken: invalid path,
 *   invalid pattern, a source that is not JSON). An error still fails closed
 *   with the configured severity, but is shown as a distinct state so
 *   operators fix the rule instead of chasing the service;
 * - groups combine their members (All of / Any of / None of);
 * - the verdict is the worst severity among failing top-level items.
 *
 * Semantics (each pinned by a guard test):
 * - a field that is not present FAILS the rule with "<path> not found" (also
 *   for negative operators like `notEquals`), unless the rule is optional
 *   (then it is skipped). `notExists` is the one operator a missing field
 *   passes; `exists` / `notExists` ignore `optional`;
 * - JSON `null` is a present value (`exists` passes, `isNull` tests it);
 * - no silent numeric coercion: ordering operators need a number (or, for
 *   `expectedType: any`, a numeric text like "12.5"); "", null, true and []
 *   are not numbers;
 * - a path that can match several values needs an explicit match mode and the
 *   offending item is reported;
 * - messages use field labels and readable JSONPaths, never internal names.
 */
import { extractErrorMessage } from "../error-utils";
import {
  type AssertionItem,
  type AssertionSet,
  type GroupMemberRule,
  type GroupMode,
  type RuleExpectedType,
  type RuleOperator,
  type RuleSeverity,
  type RuleValue,
  isAssertionGroup,
  isListOperator,
  isNumericOperator,
  isTextOperator,
  LENGTH_OPERATORS,
  OPERATOR_PHRASES,
  PATTERN_OPERATORS,
} from "./model";
import {
  childJsonPath,
  createJsonPathBudget,
  extractJsonPathValue,
  isIndefiniteJsonPath,
  type JsonPathBudget,
  queryJsonPath,
} from "./json-path";
import { evaluateLegacyOperator } from "./legacy-rule";
import { createPatternRunner, type PatternRunner } from "./safe-pattern";

// ============================================================================
// OUTCOME TYPES
// ============================================================================

export type RuleState = "pass" | "fail" | "skipped" | "error";

/** Why a rule did not pass. */
export type RuleReason =
  | "notFound"
  | "mismatch"
  | "wrongType"
  | "invalidPattern"
  | "invalidPath"
  | "sourceNotJson"
  | "ambiguousPath";

/** JSON type of an observed value, shown next to it ("200" text vs 200 number). */
export type ActualType =
  | "string"
  | "number"
  | "boolean"
  | "null"
  | "array"
  | "object";

export interface RuleOutcome {
  ruleId: string;
  groupId?: string;
  field: string;
  jsonPath?: string;
  operator: RuleOperator;
  value?: RuleValue;
  state: RuleState;
  reason?: RuleReason;
  /** Observed value (raw; truncate before storing). */
  actual?: unknown;
  actualType?: ActualType;
  /** Readable path of the value that decided the outcome, e.g. `$.items[3].status`. */
  actualPath?: string;
  /** Human-readable explanation (absent when passed). */
  message?: string;
}

export interface GroupOutcome {
  groupId: string;
  mode: GroupMode;
  label?: string;
  severity: RuleSeverity;
  state: RuleState;
  message?: string;
}

export type AssertionVerdict = "healthy" | RuleSeverity;

export interface AssertionSetEvaluation {
  verdict: AssertionVerdict;
  /** One outcome per rule, group members included, in config order. */
  rules: RuleOutcome[];
  groups: GroupOutcome[];
  /** Ids (rule or group) of the failing top-level items that set the verdict. */
  decidedBy: string[];
  /** Message of the first deciding item, for one-line summaries. */
  summary?: string;
}

/** How to label a result field in messages. */
export interface FieldDescription {
  label: string;
  /**
   * Name a JSONPath INTO this field for messages (a flow's per-step response
   * field names the step instead of showing the compiled path). Absent: the
   * path itself is the subject.
   */
  describePath?: (jsonPath: string) => string;
  unit?: string;
}

export type DescribeField = (field: string) => FieldDescription | undefined;

// ============================================================================
// VALUE HELPERS
// ============================================================================

export function actualTypeOf(value: unknown): ActualType {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "string": {
      return "string";
    }
    case "number": {
      return "number";
    }
    case "boolean": {
      return "boolean";
    }
    default: {
      return "object";
    }
  }
}

const TYPE_WORDS: Record<ActualType, string> = {
  string: "text",
  number: "number",
  boolean: "true/false",
  null: "null",
  array: "list",
  object: "object",
};

const NUMERIC_TEXT = /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;

/** A JSON number, or a numeric text when lenient. Never "", null, true, []. */
function toNumber({
  value,
  lenient,
}: {
  value: unknown;
  lenient: boolean;
}): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (lenient && typeof value === "string" && NUMERIC_TEXT.test(value)) {
    return Number(value);
  }
  return undefined;
}

/** Display an observed value with its type: `"200"` (text) vs `200`. */
export function formatValue({
  value,
  unit,
  max = 120,
}: {
  value: unknown;
  unit?: string;
  max?: number;
}): string {
  let text: string;
  if (typeof value === "string") text = JSON.stringify(value);
  else if (Array.isArray(value)) {
    text =
      value.length === 0
        ? "[] (empty list)"
        : `${JSON.stringify(value)} (${value.length} item${value.length === 1 ? "" : "s"})`;
  } else text = JSON.stringify(value) ?? String(value);
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  if (unit && typeof value === "number") text = `${text} ${unit}`;
  return text;
}

function formatExpected({
  value,
  operator,
  unit,
}: {
  value: RuleValue | undefined;
  operator: RuleOperator;
  unit?: string;
}): string {
  if (value === undefined) return "";
  if (PATTERN_OPERATORS.has(operator)) return ` /${String(value)}/`;
  if (typeof value === "number") return ` ${value}${unit ? ` ${unit}` : ""}`;
  if (LENGTH_OPERATORS.has(operator)) return ` ${String(value)}`;
  return ` ${JSON.stringify(value)}`;
}

// ============================================================================
// OPERATOR EVALUATION (one present value)
// ============================================================================

interface ValueVerdict {
  passed: boolean;
  /** Set when the value had the wrong type for the operator. */
  typeProblem?: string;
  /** Set when the rule itself cannot run (e.g. invalid pattern). */
  ruleError?: { reason: RuleReason; message: string };
}

function expectBool(value: RuleValue | undefined): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return undefined;
}

/** Lenient equality for `expectedType: any`. */
function looseEquals(actual: unknown, expected: RuleValue | undefined): boolean {
  if (expected === undefined) return false;
  if (actual === null || expected === null) {
    return actual === null && (expected === null || expected === "null");
  }
  const actualNumber = toNumber({ value: actual, lenient: true });
  const expectedNumber = toNumber({ value: expected, lenient: true });
  if (actualNumber !== undefined && expectedNumber !== undefined) {
    return actualNumber === expectedNumber;
  }
  if (typeof actual === "object") {
    return JSON.stringify(actual) === String(expected);
  }
  return String(actual) === String(expected);
}

function typedEquals({
  actual,
  expected,
  expectedType,
}: {
  actual: unknown;
  expected: RuleValue | undefined;
  expectedType: RuleExpectedType;
}): ValueVerdict {
  switch (expectedType) {
    case "any": {
      return { passed: looseEquals(actual, expected) };
    }
    case "number": {
      const want = toNumber({ value: expected, lenient: true });
      if (typeof actual !== "number") {
        return { passed: false, typeProblem: "a number" };
      }
      return { passed: want !== undefined && actual === want };
    }
    case "string": {
      if (typeof actual !== "string") {
        return { passed: false, typeProblem: "text" };
      }
      return { passed: actual === String(expected ?? "") };
    }
    case "boolean": {
      if (typeof actual !== "boolean") {
        return { passed: false, typeProblem: "true or false" };
      }
      return { passed: actual === expectBool(expected) };
    }
  }
}

function textOf({
  actual,
  expectedType,
}: {
  actual: unknown;
  expectedType: RuleExpectedType;
}): string | undefined {
  if (typeof actual === "string") return actual;
  if (
    expectedType === "any" &&
    (typeof actual === "number" || typeof actual === "boolean")
  ) {
    return String(actual);
  }
  return undefined;
}

/** Evaluate an operator against one PRESENT value. */
export function evaluateOperatorOnValue({
  operator,
  actual,
  expected,
  expectedType,
  patterns = createPatternRunner(),
}: {
  operator: RuleOperator;
  actual: unknown;
  expected: RuleValue | undefined;
  expectedType: RuleExpectedType;
  patterns?: PatternRunner;
}): ValueVerdict {
  switch (operator) {
    case "exists": {
      return { passed: true };
    }
    case "notExists": {
      return { passed: false };
    }
    case "isNull": {
      return { passed: actual === null };
    }
    case "isNotNull": {
      return { passed: actual !== null };
    }
    case "isTrue":
    case "isFalse": {
      if (typeof actual !== "boolean") {
        return { passed: false, typeProblem: "true or false" };
      }
      return { passed: actual === (operator === "isTrue") };
    }
    case "isEmpty":
    case "isNotEmpty": {
      let empty: boolean | undefined;
      if (actual === null) empty = true;
      else if (typeof actual === "string") empty = actual.trim() === "";
      else if (Array.isArray(actual)) empty = actual.length === 0;
      else if (typeof actual === "object") empty = Object.keys(actual).length === 0;
      if (empty === undefined) {
        return { passed: false, typeProblem: "text, a list or an object" };
      }
      return { passed: operator === "isEmpty" ? empty : !empty };
    }
    case "equals":
    case "notEquals": {
      const verdict = typedEquals({ actual, expected, expectedType });
      if (verdict.typeProblem) return verdict;
      return { passed: operator === "equals" ? verdict.passed : !verdict.passed };
    }
    default: {
      break;
    }
  }

  if (isNumericOperator(operator)) {
    const want = toNumber({ value: expected, lenient: true });
    if (want === undefined) {
      return {
        passed: false,
        ruleError: {
          reason: "mismatch",
          message: `the expected value ${JSON.stringify(expected)} is not a number`,
        },
      };
    }
    const got = toNumber({ value: actual, lenient: expectedType === "any" });
    if (got === undefined) return { passed: false, typeProblem: "a number" };
    switch (operator) {
      case "lessThan": {
        return { passed: got < want };
      }
      case "lessThanOrEqual": {
        return { passed: got <= want };
      }
      case "greaterThan": {
        return { passed: got > want };
      }
      default: {
        return { passed: got >= want };
      }
    }
  }

  if (isTextOperator(operator)) {
    const text = textOf({ actual, expectedType });
    if (text === undefined) return { passed: false, typeProblem: "text" };
    const needle = String(expected ?? "");
    if (PATTERN_OPERATORS.has(operator)) {
      const { match, problem } = patterns.exec({ pattern: needle, text });
      if (problem) {
        return {
          passed: false,
          ruleError: { reason: "invalidPattern", message: problem },
        };
      }
      const matched = match !== undefined;
      return { passed: operator === "matches" ? matched : !matched };
    }
    switch (operator) {
      case "contains": {
        return { passed: text.includes(needle) };
      }
      case "notContains": {
        return { passed: !text.includes(needle) };
      }
      case "startsWith": {
        return { passed: text.startsWith(needle) };
      }
      default: {
        return { passed: text.endsWith(needle) };
      }
    }
  }

  if (isListOperator(operator)) {
    if (!Array.isArray(actual)) return { passed: false, typeProblem: "a list" };
    if (LENGTH_OPERATORS.has(operator)) {
      const want = toNumber({ value: expected, lenient: true });
      if (want === undefined) {
        return {
          passed: false,
          ruleError: {
            reason: "mismatch",
            message: `the expected length ${JSON.stringify(expected)} is not a number`,
          },
        };
      }
      switch (operator) {
        case "lengthEquals": {
          return { passed: actual.length === want };
        }
        case "lengthGreaterThan": {
          return { passed: actual.length > want };
        }
        default: {
          return { passed: actual.length < want };
        }
      }
    }
    const found = actual.some((item) => {
      const verdict = typedEquals({ actual: item, expected, expectedType });
      return verdict.passed && !verdict.typeProblem;
    });
    return { passed: operator === "includes" ? found : !found };
  }

  return { passed: false };
}

// ============================================================================
// RULE EVALUATION
// ============================================================================

/** A value a rule reads: absent, or present with its readable path. */
type Lookup =
  | { kind: "missing" }
  | { kind: "values"; values: Array<{ path: string; value: unknown }>; many: boolean }
  | { kind: "error"; reason: RuleReason; message: string };

export interface EvaluateSetInput {
  set: AssertionSet;
  /** The collector result (one record of fields). */
  result: Record<string, unknown>;
  describeField?: DescribeField;
  /**
   * Outcomes already decided on the ORIGINAL values, by id of a top-level rule.
   * For a result whose sensitive values are masked: the state is authoritative,
   * while the message and the shown value still come from `result`.
   */
  settledStates?: Readonly<Record<string, RuleState>>;
}

/** What the rules of one evaluation share. */
interface EvaluationContext {
  readSource: ReturnType<typeof createSourceReader>;
  patterns: PatternRunner;
  jsonPathBudget: JsonPathBudget;
}

function createEvaluationContext(result: Record<string, unknown>): EvaluationContext {
  return {
    readSource: createSourceReader(result),
    patterns: createPatternRunner(),
    jsonPathBudget: createJsonPathBudget(),
  };
}

/** Parse a JSON source field once per evaluation. */
function createSourceReader(result: Record<string, unknown>) {
  const cache = new Map<string, { json?: unknown; error?: string }>();
  return (field: string) => {
    const cached = cache.get(field);
    if (cached) return cached;
    const raw = result[field];
    let entry: { json?: unknown; error?: string };
    if (raw === undefined) entry = { error: "missing" };
    else if (typeof raw === "string") {
      try {
        entry = { json: JSON.parse(raw) };
      } catch {
        entry = {
          error:
            raw.trim() === ""
              ? `${field} is empty, so it is not JSON`
              : `${field} is not valid JSON`,
        };
      }
    } else entry = { json: raw };
    cache.set(field, entry);
    return entry;
  };
}

/** Strip the editor's legacy `.$` suffix (`body.$` -> `body`). */
function sourceFieldOf(field: string): string {
  return field.endsWith(".$") ? field.slice(0, -2) : field;
}

function lookup({
  rule,
  result,
  context,
}: {
  rule: GroupMemberRule;
  result: Record<string, unknown>;
  context: EvaluationContext;
}): Lookup {
  const path = rule.jsonPath?.trim();
  if (path) {
    const source = context.readSource(sourceFieldOf(rule.field));
    if (source.error === "missing") return { kind: "missing" };
    if (source.error) {
      return { kind: "error", reason: "sourceNotJson", message: source.error };
    }
    let matches;
    try {
      matches = queryJsonPath({ path, json: source.json, budget: context.jsonPathBudget });
    } catch (error) {
      return {
        kind: "error",
        reason: "invalidPath",
        message: `invalid JSONPath: ${extractErrorMessage(error)}`,
      };
    }
    if (matches.length === 0) return { kind: "missing" };
    return {
      kind: "values",
      values: matches,
      many: isIndefiniteJsonPath(path),
    };
  }
  const field = sourceFieldOf(rule.field);
  if (!(field in result) || result[field] === undefined) {
    return { kind: "missing" };
  }
  return {
    kind: "values",
    values: [{ path: field, value: result[field] }],
    many: false,
  };
}

function subjectOf({
  rule,
  describeField,
}: {
  rule: Pick<GroupMemberRule, "field" | "jsonPath">;
  describeField?: DescribeField;
}): { subject: string; unit?: string } {
  const path = rule.jsonPath?.trim();
  const field = sourceFieldOf(rule.field);
  const described = describeField?.(field);
  if (path) {
    return { subject: described?.describePath?.(path) ?? path };
  }
  return { subject: described?.label ?? field, unit: described?.unit };
}

/** Expand a value list into the candidates a match mode quantifies over. */
function candidatesOf({
  rule,
  found,
}: {
  rule: GroupMemberRule;
  found: Extract<Lookup, { kind: "values" }>;
}): Array<{ path: string; value: unknown }> {
  if (found.many) return found.values;
  const only = found.values[0];
  if (only && Array.isArray(only.value)) {
    return only.value.map((value, index) => ({
      path: childJsonPath({
        parent: rule.jsonPath?.trim() ? only.path : `${only.path}`,
        key: index,
      }),
      value,
    }));
  }
  return found.values;
}

/** Evaluate a rule written before 1.0 with the comparison it was written for. */
function legacyOutcome({
  rule,
  result,
  context,
  subject,
  phrase,
  unit,
}: {
  rule: GroupMemberRule;
  result: Record<string, unknown>;
  context: EvaluationContext;
  subject: string;
  phrase: string;
  unit?: string;
}): Pick<RuleOutcome, "state" | "reason" | "actual" | "actualType" | "message"> {
  const field = sourceFieldOf(rule.field);
  const path = rule.jsonPath?.trim();
  let actual: unknown = result[field];
  if (path) {
    const source = context.readSource(field);
    if (source.error === "missing" || source.json === null) {
      return { state: "fail", reason: "notFound", message: `${subject} not found` };
    }
    if (source.error) {
      return { state: "error", reason: "sourceNotJson", message: `Rule cannot run: ${source.error}` };
    }
    try {
      actual = extractJsonPathValue({ path, json: source.json, budget: context.jsonPathBudget });
    } catch (error) {
      return {
        state: "error",
        reason: "invalidPath",
        message: `Rule cannot run: invalid JSONPath: ${extractErrorMessage(error)}`,
      };
    }
  }
  const observed =
    actual === undefined ? {} : { actual, actualType: actualTypeOf(actual) };
  // A JSONPath rule compared with the expected value as text.
  const expected = path && rule.value !== undefined ? String(rule.value) : rule.value;
  let passed: boolean;
  try {
    const { patterns } = context;
    passed = evaluateLegacyOperator({ operator: rule.operator, actual, expected, patterns });
  } catch (error) {
    return {
      state: "error",
      reason: "invalidPattern",
      ...observed,
      message: `Rule cannot run: ${extractErrorMessage(error)}`,
    };
  }
  if (passed) return { state: "pass", ...observed };
  return actual === undefined
    ? { state: "fail", reason: "notFound", message: `${subject} not found` }
    : {
        state: "fail",
        reason: "mismatch",
        ...observed,
        message: `${subject} should ${phrase}, but was ${formatValue({ value: actual, unit })}`,
      };
}

/** Evaluate one rule against a result. */
export function evaluateRule({
  rule,
  result,
  describeField,
  context = createEvaluationContext(result),
}: {
  rule: GroupMemberRule;
  result: Record<string, unknown>;
  describeField?: DescribeField;
  context?: EvaluationContext;
}): RuleOutcome {
  const base = {
    ruleId: rule.id,
    field: rule.field,
    ...(rule.jsonPath?.trim() ? { jsonPath: rule.jsonPath.trim() } : {}),
    operator: rule.operator,
    ...(rule.value === undefined ? {} : { value: rule.value }),
  };
  const { subject, unit } = subjectOf({ rule, describeField });
  const phrase = `${OPERATOR_PHRASES[rule.operator]}${formatExpected({
    value: rule.value,
    operator: rule.operator,
    unit,
  })}`;

  if (rule.unreadable) {
    return { ...base, state: "error", message: `Rule cannot run: ${rule.unreadable}` };
  }
  if (rule.legacyComparison) {
    return { ...base, ...legacyOutcome({ rule, result, context, subject, phrase, unit }) };
  }

  const found = lookup({ rule, result, context });

  if (found.kind === "error") {
    return {
      ...base,
      state: "error",
      reason: found.reason,
      message: `Rule cannot run: ${found.message}`,
    };
  }

  if (found.kind === "missing") {
    if (rule.operator === "notExists") return { ...base, state: "pass" };
    if (rule.optional && rule.operator !== "exists") {
      return {
        ...base,
        state: "skipped",
        reason: "notFound",
        message: `Skipped: ${subject} is not present`,
      };
    }
    return {
      ...base,
      state: "fail",
      reason: "notFound",
      message: `${subject} not found`,
    };
  }

  if (rule.operator === "notExists") {
    const first = found.values[0];
    return {
      ...base,
      state: "fail",
      reason: "mismatch",
      actual: first?.value,
      actualType: actualTypeOf(first?.value),
      actualPath: first?.path,
      message: `${subject} should not exist, but was ${formatValue({ value: first?.value, unit })}`,
    };
  }

  // A path that can match several values must say how to quantify them.
  if (found.many && rule.match === undefined) {
    return {
      ...base,
      state: "error",
      reason: "ambiguousPath",
      message: `Rule cannot run: ${subject} can match several values; choose every, any, none or an index`,
    };
  }

  const judge = (value: unknown) =>
    evaluateOperatorOnValue({
      operator: rule.operator,
      actual: value,
      expected: rule.value,
      expectedType: rule.expectedType,
      patterns: context.patterns,
    });

  const describeFailure = ({
    path,
    value,
    verdict,
    prefix,
  }: {
    path: string;
    value: unknown;
    verdict: ValueVerdict;
    prefix: string;
  }): RuleOutcome => {
    if (verdict.ruleError) {
      return {
        ...base,
        state: "error",
        reason: verdict.ruleError.reason,
        message: `Rule cannot run: ${verdict.ruleError.message}`,
      };
    }
    const type = actualTypeOf(value);
    const shown = formatValue({ value, unit });
    return {
      ...base,
      state: "fail",
      reason: verdict.typeProblem ? "wrongType" : "mismatch",
      actual: value,
      actualType: type,
      actualPath: path,
      message: verdict.typeProblem
        ? `${prefix} should ${phrase}, but was ${shown} (${TYPE_WORDS[type]}, not ${verdict.typeProblem})`
        : `${prefix} should ${phrase}, but was ${shown}`,
    };
  };

  const pass = (path: string, value: unknown): RuleOutcome => ({
    ...base,
    state: "pass",
    actual: value,
    actualType: actualTypeOf(value),
    actualPath: path,
  });

  if (rule.match === undefined) {
    const only = found.values[0]!;
    const verdict = judge(only.value);
    return verdict.passed && !verdict.ruleError
      ? pass(only.path, only.value)
      : describeFailure({ ...only, verdict, prefix: subject });
  }

  const candidates = candidatesOf({ rule, found });
  if (candidates.length === 0) {
    if (rule.optional) {
      return {
        ...base,
        state: "skipped",
        reason: "notFound",
        message: `Skipped: ${subject} has no items`,
      };
    }
    return {
      ...base,
      state: "fail",
      reason: "notFound",
      message: `${subject} has no items`,
    };
  }

  switch (rule.match) {
    case "index": {
      const index = rule.index ?? 0;
      const item = candidates[index];
      if (!item) {
        if (rule.optional) {
          return {
            ...base,
            state: "skipped",
            reason: "notFound",
            message: `Skipped: ${subject} has no item ${index}`,
          };
        }
        return {
          ...base,
          state: "fail",
          reason: "notFound",
          message: `${subject} has no item ${index} (${candidates.length} item${candidates.length === 1 ? "" : "s"})`,
        };
      }
      const verdict = judge(item.value);
      return verdict.passed && !verdict.ruleError
        ? pass(item.path, item.value)
        : describeFailure({ ...item, verdict, prefix: item.path });
    }
    case "every": {
      for (const item of candidates) {
        const verdict = judge(item.value);
        if (!verdict.passed || verdict.ruleError) {
          return describeFailure({
            ...item,
            verdict,
            prefix: `Every ${subject} should hold; ${item.path}`,
          });
        }
      }
      return pass(candidates[0]!.path, candidates[0]!.value);
    }
    case "any": {
      let firstProblem: { item: (typeof candidates)[number]; verdict: ValueVerdict } | undefined;
      for (const item of candidates) {
        const verdict = judge(item.value);
        if (verdict.ruleError) {
          return describeFailure({ ...item, verdict, prefix: subject });
        }
        if (verdict.passed) return pass(item.path, item.value);
        firstProblem ??= { item, verdict };
      }
      const shown = candidates
        .slice(0, 3)
        .map((item) => formatValue({ value: item.value, unit, max: 40 }))
        .join(", ");
      return {
        ...base,
        state: "fail",
        reason: firstProblem?.verdict.typeProblem ? "wrongType" : "mismatch",
        actual: firstProblem?.item.value,
        actualType: actualTypeOf(firstProblem?.item.value),
        actualPath: firstProblem?.item.path,
        message: `At least one ${subject} should ${phrase}, but none of ${candidates.length} did (${shown}${candidates.length > 3 ? ", …" : ""})`,
      };
    }
    case "none": {
      for (const item of candidates) {
        const verdict = judge(item.value);
        if (verdict.ruleError) {
          return describeFailure({ ...item, verdict, prefix: subject });
        }
        if (verdict.passed) {
          return {
            ...base,
            state: "fail",
            reason: "mismatch",
            actual: item.value,
            actualType: actualTypeOf(item.value),
            actualPath: item.path,
            message: `No ${subject} should ${phrase}, but ${item.path} was ${formatValue({ value: item.value, unit })}`,
          };
        }
      }
      return pass(candidates[0]!.path, candidates[0]!.value);
    }
  }
}

// ============================================================================
// GROUP + SET EVALUATION
// ============================================================================

const MODE_WORDS: Record<GroupMode, string> = {
  all: "All of",
  any: "Any of",
  none: "None of",
};

function combineGroup({
  mode,
  members,
  label,
}: {
  mode: GroupMode;
  members: RuleOutcome[];
  label: string;
}): { state: RuleState; message?: string } {
  const errored = members.find((m) => m.state === "error");
  if (errored) {
    return { state: "error", message: `${label}: ${errored.message ?? "a rule cannot run"}` };
  }
  const active = members.filter((m) => m.state !== "skipped");
  if (active.length === 0) {
    return { state: "skipped", message: `${label}: every rule was skipped` };
  }
  switch (mode) {
    case "all": {
      const failing = active.filter((m) => m.state === "fail");
      return failing.length === 0
        ? { state: "pass" }
        : {
            state: "fail",
            message: `${label}: ${failing.map((m) => m.message).join("; ")}`,
          };
    }
    case "any": {
      return active.some((m) => m.state === "pass")
        ? { state: "pass" }
        : {
            state: "fail",
            message: `${label}: none held (${active.map((m) => m.message).join("; ")})`,
          };
    }
    case "none": {
      // A required member whose field is missing fails the group: the rule
      // could not be checked, which never counts as "condition not true".
      const missing = active.find((m) => m.reason === "notFound");
      if (missing) return { state: "fail", message: `${label}: ${missing.message}` };
      const held = active.filter((m) => m.state === "pass");
      return held.length === 0
        ? { state: "pass" }
        : {
            state: "fail",
            message: `${label}: this should not hold, but did: ${held
              .map((m) => describeHeld(m))
              .join("; ")}`,
          };
    }
  }
}

function describeHeld(outcome: RuleOutcome): string {
  const subject = outcome.jsonPath ?? outcome.field;
  const value =
    outcome.actual === undefined ? "" : ` (${formatValue({ value: outcome.actual })})`;
  return `${subject} ${OPERATOR_PHRASES[outcome.operator].replace(/^be /, "is ")}${formatExpected({ value: outcome.value, operator: outcome.operator })}${value}`;
}

const SEVERITY_RANK: Record<AssertionVerdict, number> = {
  healthy: 0,
  degraded: 1,
  unhealthy: 2,
};

/** Worse of two verdicts. */
export function worseVerdict(
  a: AssertionVerdict,
  b: AssertionVerdict,
): AssertionVerdict {
  return SEVERITY_RANK[b] > SEVERITY_RANK[a] ? b : a;
}

/** Apply a state decided on the original values to an outcome read from masked ones. */
function settleOutcome({
  outcome,
  state,
  describeField,
}: {
  outcome: RuleOutcome;
  state: RuleState | undefined;
  describeField?: DescribeField;
}): RuleOutcome {
  if (state === undefined || state === outcome.state) return outcome;
  const { reason: _reason, message: _message, ...kept } = outcome;
  if (state === "pass") return { ...kept, state };
  const { subject } = subjectOf({ rule: outcome, describeField });
  // The masked value cannot explain the outcome, so the message only names it.
  return {
    ...kept,
    state,
    message: {
      fail: `${subject} did not match (its value is hidden)`,
      skipped: `Skipped: ${subject} is not present`,
      error: `Rule cannot run on ${subject} (its value is hidden)`,
    }[state],
  };
}

/** Evaluate an assertion set against a result. */
export function evaluateAssertionSet({
  set,
  result,
  describeField,
  settledStates = {},
}: EvaluateSetInput): AssertionSetEvaluation {
  const context = createEvaluationContext(result);
  const rules: RuleOutcome[] = [];
  const groups: GroupOutcome[] = [];
  const failing: Array<{ id: string; severity: RuleSeverity; message?: string }> = [];

  const evaluateItem = (item: AssertionItem) => {
    if (isAssertionGroup(item)) {
      const members = item.rules.map((rule) => ({
        ...evaluateRule({ rule, result, describeField, context }),
        groupId: item.id,
      }));
      rules.push(...members);
      const label = item.label?.trim() || MODE_WORDS[item.mode];
      const combined = combineGroup({ mode: item.mode, members, label });
      groups.push({
        groupId: item.id,
        mode: item.mode,
        ...(item.label ? { label: item.label } : {}),
        severity: item.severity,
        state: combined.state,
        ...(combined.message ? { message: combined.message } : {}),
      });
      if (combined.state === "fail" || combined.state === "error") {
        failing.push({ id: item.id, severity: item.severity, message: combined.message });
      }
      return;
    }
    const outcome = settleOutcome({
      outcome: evaluateRule({ rule: item, result, describeField, context }),
      state: settledStates[item.id],
      describeField,
    });
    rules.push(outcome);
    if (outcome.state === "fail" || outcome.state === "error") {
      failing.push({ id: item.id, severity: item.severity, message: outcome.message });
    }
  };

  for (const item of set) evaluateItem(item);

  let verdict: AssertionVerdict = "healthy";
  for (const entry of failing) verdict = worseVerdict(verdict, entry.severity);
  const deciding = failing.filter((entry) => entry.severity === verdict);

  return {
    verdict,
    rules,
    groups,
    decidedBy: verdict === "healthy" ? [] : deciding.map((entry) => entry.id),
    ...(deciding[0]?.message ? { summary: deciding[0].message } : {}),
  };
}
