/**
 * Plain-language rule sentences. ONE implementation for every surface that
 * shows a rule as text: the rule editor's read-only rows, the review / AI
 * summary (`describeRule` in healthcheck-common), the pick popover and the
 * result viewer's rule outcomes, so a rule reads the same everywhere.
 *
 * - Numbers are never quoted ("Status code is less than 400").
 * - A JSONPath reads as a field of its source ("field completed in the
 *   response body"), never as raw `$.completed`.
 * - The quantifier of a multi-value path is always said ("every value of").
 */
import {
  OPERATOR_LABELS,
  isValuelessOperator,
  type RuleExpectedType,
  type RuleMatchMode,
  type RuleOperator,
} from "./model";
import type { AssertableKind } from "./collector-result";

const MATCH_PREFIX: Record<Exclude<RuleMatchMode, "index">, string> = {
  every: "every value of",
  any: "any value of",
  none: "no value of",
};

const NUMERIC_TEXT = /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;
const MAX_SHOWN_VALUE = 60;

/** "Response body" -> "response body"; acronyms ("HTTP headers") keep their case. */
function lowerLabel(label: string): string {
  const second = label.charAt(1);
  return second && second === second.toUpperCase() && second !== second.toLowerCase()
    ? label
    : label.charAt(0).toLowerCase() + label.slice(1);
}

/**
 * A JSONPath as a readable field name: `$.data.items[*].ok` ->
 * `data.items[*].ok`, `$['content type']` -> `content type`. The whole value
 * (`$`) is undefined.
 */
export function readableJsonPath(jsonPath: string | undefined): string | undefined {
  const trimmed = jsonPath?.trim();
  if (!trimmed || trimmed === "$") return undefined;
  const readable = trimmed
    .replace(/^\$/, "")
    .replaceAll(/\[\s*'([^']*)'\s*\]/g, ".$1")
    .replaceAll(/\[\s*"((?:[^"\\]|\\.)*)"\s*\]/g, ".$1")
    .replace(/^\./, "");
  return readable || undefined;
}

/**
 * What a rule reads: "Status code", "field completed in the response body",
 * "every value of field items[*].ok in the response body", "item 2 of ...".
 */
export function ruleSubject({
  label,
  jsonPath,
  match,
  index,
}: {
  label: string;
  jsonPath?: string;
  match?: RuleMatchMode;
  index?: number;
}): string {
  const path = readableJsonPath(jsonPath);
  const subject = path ? `field ${path} in the ${lowerLabel(label)}` : label;
  if (match === "index") return `item ${index ?? 0} of ${subject}`;
  return match ? `${MATCH_PREFIX[match]} ${subject}` : subject;
}

/**
 * The expected value as shown: numbers, booleans and numeric-looking text
 * compared leniently are bare; other text is quoted; long values are clipped.
 */
export function ruleValueText({
  value,
  unit,
  expectedType,
}: {
  value: unknown;
  unit?: string;
  expectedType?: RuleExpectedType;
}): string {
  let shown: string;
  if (typeof value === "string") {
    shown = NUMERIC_TEXT.test(value) && expectedType !== "string" ? value.trim() : JSON.stringify(value);
  } else {
    shown = JSON.stringify(value) ?? String(value);
  }
  if (shown.length > MAX_SHOWN_VALUE) shown = `${shown.slice(0, MAX_SHOWN_VALUE - 1)}…`;
  const numeric = typeof value === "number" || (typeof value === "string" && NUMERIC_TEXT.test(value));
  return unit && numeric ? `${shown} ${unit}` : shown;
}

/** Input of {@link ruleSentence}. */
export interface RuleSentenceInput {
  /** Label of the result field ("Status code"); the field key when unknown. */
  label: string;
  jsonPath?: string;
  operator: RuleOperator;
  value?: unknown;
  /** Unit of the field ("ms"), shown after a numeric value. */
  unit?: string;
  expectedType?: RuleExpectedType;
  match?: RuleMatchMode;
  index?: number;
}

/**
 * The rule as one sentence, capitalized: "Status code is less than 400",
 * "Field completed in the response body is false", "Every value of field
 * items[*].ok in the response body is true".
 */
export function ruleSentence(input: RuleSentenceInput): string {
  const subject = ruleSubject(input);
  const value =
    input.value === undefined || isValuelessOperator(input.operator)
      ? ""
      : ` ${ruleValueText({ value: input.value, unit: input.unit, expectedType: input.expectedType })}`;
  const sentence = `${subject} ${OPERATOR_LABELS[input.operator]}${value}`;
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/**
 * What a rule expected, worded to follow "expected" in a failure line
 * ("expected less than 1", "expected 200", "expected to contain \"ok\"").
 */
const EXPECTED_PHRASES: Record<RuleOperator, string> = {
  equals: "",
  notEquals: "not",
  lessThan: "less than",
  lessThanOrEqual: "at most",
  greaterThan: "greater than",
  greaterThanOrEqual: "at least",
  contains: "to contain",
  notContains: "not to contain",
  startsWith: "to start with",
  endsWith: "to end with",
  matches: "to match the pattern",
  notMatches: "not to match the pattern",
  includes: "to include",
  notIncludes: "not to include",
  lengthEquals: "this many items:",
  lengthGreaterThan: "more items than",
  lengthLessThan: "fewer items than",
  exists: "to be present",
  notExists: "to be absent",
  isNull: "null",
  isNotNull: "not null",
  isEmpty: "empty",
  isNotEmpty: "not empty",
  isTrue: "true",
  isFalse: "false",
};

/** "expected less than 1", "expected 200 ms", "expected to be present". */
export function expectedPhrase({
  operator,
  value,
  unit,
  expectedType,
}: {
  operator: RuleOperator;
  value?: unknown;
  unit?: string;
  expectedType?: RuleExpectedType;
}): string {
  const shown =
    value === undefined || isValuelessOperator(operator)
      ? ""
      : ruleValueText({ value, unit, expectedType });
  return ["expected", EXPECTED_PHRASES[operator], shown].filter((part) => part.length > 0).join(" ");
}

/** Input of {@link ruleFailureClause}. */
export interface RuleFailureClauseInput extends RuleSentenceInput {
  /**
   * The observed value as display text (strings JSON-quoted), as a run stores
   * it. Absent when nothing was read.
   */
  actual?: string;
  /** Why the rule did not hold: `notFound` reads as "missing". */
  reason?: string;
}

/**
 * A failed rule as one plain clause, in the field's label (never its key):
 * "occurrences 1, expected less than 1", "status code 500, expected 200",
 * "response time 812 ms, expected less than 500 ms", "field data.ok in the
 * response body is missing, expected true". Lower-case, so a caller can put
 * the check item's name in front ("HTTP request: status code 500, ...").
 */
export function ruleFailureClause(input: RuleFailureClauseInput): string {
  const subject = lowerLabel(ruleSubject(input));
  const expected = expectedPhrase(input);
  if (input.reason === "notFound" || input.actual === undefined) {
    return `${subject} is missing, ${expected}`;
  }
  const numeric = NUMERIC_TEXT.test(input.actual);
  let actual = input.actual;
  if (actual.length > MAX_SHOWN_VALUE) actual = `${actual.slice(0, MAX_SHOWN_VALUE - 1)}…`;
  const shown = input.unit && numeric ? `${actual} ${input.unit}` : actual;
  return `${subject} ${shown}, ${expected}`;
}

const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The smallest "round" number (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 x 10^n) at or above `value`. */
export function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = NICE_STEPS.find((candidate) => candidate * magnitude >= value - 1e-9) ?? 10;
  // Avoid float noise such as 0.30000000000000004.
  return Number((step * magnitude).toPrecision(12));
}

/** Kinds whose values are measurements: a rule bounds them instead of pinning one reading. */
const MEASURED_KINDS: ReadonlySet<AssertableKind> = new Set(["duration", "bytes", "percent"]);

/**
 * Whether a picked number is a measurement (a timing, a size, a percentage,
 * any number with a unit), where "is less than" a headroom bound makes a
 * useful rule and "equals this one reading" does not. Codes, counts without
 * a unit and enums compare by equality.
 */
export function isMeasuredField(field: { kind: AssertableKind; unit?: string } | undefined): boolean {
  if (!field) return false;
  return MEASURED_KINDS.has(field.kind) || (field.kind === "number" && !!field.unit);
}

/**
 * The bound to suggest for a measured reading: about 2.5x the value, rounded
 * up to a round number (22 ms -> 60 ms, 480 ms -> 1500 ms). A percentage is
 * capped at 100 ("is at most 100"). Zero or a negative reading has no useful
 * bound and stays an equality.
 */
export function suggestMeasuredBound({
  value,
  kind,
}: {
  value: number;
  kind: AssertableKind;
}): { operator: RuleOperator; value: number } {
  if (!Number.isFinite(value) || value <= 0) return { operator: "equals", value };
  const bound = niceCeiling(value * 2.5);
  if (kind === "percent" && bound >= 100) return { operator: "lessThanOrEqual", value: 100 };
  return { operator: "lessThan", value: bound };
}
