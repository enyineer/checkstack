/**
 * Structured "condition builder" model for trigger / `wait_for_trigger`
 * filters, and the two-way mapping between it and the bare filter
 * expression stored in the definition.
 *
 * The stored value stays a plain expression string (the backend contract is
 * unchanged), so every filter the builder writes is an ordinary expression
 * the template engine evaluates. The builder covers the common shape -
 * a flat list of `field <operator> value` rows joined by ALL (`&&`) or ANY
 * (`||`). Anything richer (nested groups, field-to-field comparisons,
 * arbitrary filters, ternaries) does not parse into the model and the editor
 * falls back to the raw expression input, so no existing filter is ever
 * rewritten behind the user's back.
 *
 * Operator encodings (all valid template-engine grammar):
 *
 *   equals            field == value
 *   not_equals        field != value
 *   lt / lte / gt / gte  field < value, ...
 *   in                field == a || field == b        (parenthesized under ALL)
 *   not_in            field != a && field != b        (parenthesized under ANY)
 *   contains          (field | contains(value))
 *   not_contains      !(field | contains(value))
 *   is_set            field                           (truthy)
 *   is_not_set        !field                          (falsy)
 */
import { extractErrorMessage } from "@checkstack/common";
import { parseCondition, type Expr } from "@checkstack/template-engine";

// ─── Model ───────────────────────────────────────────────────────────────
//
// Editor-local UI state only - never persisted or received over the wire
// (the stored value is the expression string), so plain types suffice.

export type FilterLiteral = string | number | boolean | null;

export const FILTER_OPERATORS = [
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "not_contains",
  "lt",
  "lte",
  "gt",
  "gte",
  "is_set",
  "is_not_set",
] as const;

export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export interface FilterCondition {
  /** Runtime-parseable field reference (a completion field's `templateRef`). */
  field: string;
  operator: FilterOperator;
  /** Operand for single-value operators. */
  value?: FilterLiteral;
  /** Operands for `in` / `not_in`. */
  values?: FilterLiteral[];
}

export interface FilterBuilderModel {
  combinator: "and" | "or";
  conditions: FilterCondition[];
}

export const EMPTY_FILTER_MODEL: FilterBuilderModel = {
  combinator: "and",
  conditions: [],
};

// ─── Operator metadata ───────────────────────────────────────────────────

export type OperatorArity = "none" | "single" | "multi";

export const OPERATOR_META: Record<
  FilterOperator,
  { label: string; arity: OperatorArity }
> = {
  equals: { label: "equals", arity: "single" },
  not_equals: { label: "does not equal", arity: "single" },
  in: { label: "is one of", arity: "multi" },
  not_in: { label: "is none of", arity: "multi" },
  contains: { label: "contains", arity: "single" },
  not_contains: { label: "does not contain", arity: "single" },
  lt: { label: "is less than", arity: "single" },
  lte: { label: "is at most", arity: "single" },
  gt: { label: "is greater than", arity: "single" },
  gte: { label: "is at least", arity: "single" },
  is_set: { label: "is set", arity: "none" },
  is_not_set: { label: "is not set", arity: "none" },
};

/** Coarse value kind of a field, derived from its scope type label + enum. */
export type FieldValueKind = "enum" | "boolean" | "number" | "array" | "string";

export function fieldValueKind(field: {
  type: string;
  enumValues?: ReadonlyArray<string | number | boolean>;
}): FieldValueKind {
  if (field.enumValues && field.enumValues.length > 0) return "enum";
  const type = field.type.toLowerCase();
  if (type === "boolean") return "boolean";
  if (type === "number" || type === "integer") return "number";
  if (type.startsWith("array") || type.endsWith("[]")) return "array";
  return "string";
}

/**
 * The operators that make sense for a field kind. Unknown fields (a path
 * typed by hand that isn't in scope) get the string set plus the numeric
 * comparators, since their type can't be inferred.
 */
export function operatorsForKind(
  kind: FieldValueKind | undefined,
): FilterOperator[] {
  switch (kind) {
    case "enum": {
      return ["equals", "not_equals", "in", "not_in", "is_set", "is_not_set"];
    }
    case "boolean": {
      return ["equals", "not_equals", "is_set", "is_not_set"];
    }
    case "number": {
      return ["equals", "not_equals", "lt", "lte", "gt", "gte", "in", "not_in"];
    }
    case "array": {
      return ["contains", "not_contains", "is_set", "is_not_set"];
    }
    case "string": {
      return [
        "equals",
        "not_equals",
        "contains",
        "not_contains",
        "in",
        "not_in",
        "is_set",
        "is_not_set",
      ];
    }
    case undefined: {
      return [...FILTER_OPERATORS];
    }
  }
}

// ─── Serialization (model → expression) ──────────────────────────────────

/** Encode a literal in the template-engine's literal grammar. */
export function formatLiteral(value: FilterLiteral): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    // The grammar has no unary minus / exponent form; a negative or
    // non-plain number is written as a string, which `==` and the numeric
    // comparators coerce back to a number at evaluation time.
    const text = String(value);
    return Number.isFinite(value) && /^\d+(\.\d+)?$/.test(text)
      ? text
      : quoteString(text);
  }
  return quoteString(value);
}

/** Double-quote a string using only the escapes the engine tokenizer knows. */
function quoteString(value: string): string {
  const escaped = value
    .replaceAll("\\", String.raw`\\`)
    .replaceAll('"', String.raw`\"`)
    .replaceAll("\n", String.raw`\n`)
    .replaceAll("\r", String.raw`\r`)
    .replaceAll("\t", String.raw`\t`);
  return `"${escaped}"`;
}

/** True when the condition has everything it needs to be written out. */
export function isConditionComplete(condition: FilterCondition): boolean {
  if (condition.field.trim() === "") return false;
  const { arity } = OPERATOR_META[condition.operator];
  if (arity === "none") return true;
  if (arity === "multi") return (condition.values?.length ?? 0) > 0;
  return condition.value !== undefined;
}

/**
 * Serialize one condition. `parent` is the combinator it is joined under,
 * which decides whether a multi-value disjunction/conjunction needs parens.
 */
function serializeCondition(
  condition: FilterCondition,
  parent: "and" | "or",
  standalone: boolean,
): string {
  const field = condition.field.trim();
  const value = condition.value ?? null;
  switch (condition.operator) {
    case "equals": {
      return `${field} == ${formatLiteral(value)}`;
    }
    case "not_equals": {
      return `${field} != ${formatLiteral(value)}`;
    }
    case "lt": {
      return `${field} < ${formatLiteral(value)}`;
    }
    case "lte": {
      return `${field} <= ${formatLiteral(value)}`;
    }
    case "gt": {
      return `${field} > ${formatLiteral(value)}`;
    }
    case "gte": {
      return `${field} >= ${formatLiteral(value)}`;
    }
    case "contains": {
      return `(${field} | contains(${formatLiteral(value)}))`;
    }
    case "not_contains": {
      return `!(${field} | contains(${formatLiteral(value)}))`;
    }
    case "is_set": {
      return field;
    }
    case "is_not_set": {
      return `!${field}`;
    }
    case "in": {
      const values = condition.values ?? [];
      if (values.length === 1) return `${field} == ${formatLiteral(values[0]!)}`;
      const body = values
        .map((v) => `${field} == ${formatLiteral(v)}`)
        .join(" || ");
      return parent === "and" && !standalone ? `(${body})` : body;
    }
    case "not_in": {
      const values = condition.values ?? [];
      if (values.length === 1) return `${field} != ${formatLiteral(values[0]!)}`;
      const body = values
        .map((v) => `${field} != ${formatLiteral(v)}`)
        .join(" && ");
      return parent === "or" && !standalone ? `(${body})` : body;
    }
  }
}

/**
 * Write the model as a bare expression. Incomplete rows (no field yet, or a
 * missing value) are skipped so a half-built row never produces an invalid
 * filter; an empty result means "no filter".
 */
export function serializeFilterModel(model: FilterBuilderModel): string {
  const complete = model.conditions.filter((c) => isConditionComplete(c));
  const standalone = complete.length === 1;
  const joiner = model.combinator === "and" ? " && " : " || ";
  return complete
    .map((c) => serializeCondition(c, model.combinator, standalone))
    .join(joiner);
}

// ─── Parsing (expression → model) ────────────────────────────────────────

export type ParseFilterResult =
  | { ok: true; model: FilterBuilderModel }
  | { ok: false; reason: string };

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Rebuild a member/index chain into the canonical `templateRef` form
 * (`a.b["non-ident"][0]`). Returns null for anything that isn't a pure
 * field reference.
 */
function fieldRef(expr: Expr): string | null {
  switch (expr.kind) {
    case "identifier": {
      return expr.name;
    }
    case "member": {
      const base = fieldRef(expr.object);
      return base === null ? null : `${base}.${expr.property}`;
    }
    case "index": {
      const base = fieldRef(expr.object);
      if (base === null || expr.index.kind !== "literal") return null;
      const key = expr.index.value;
      if (typeof key === "number") return `${base}[${key}]`;
      if (typeof key === "string") {
        return IDENTIFIER_RE.test(key)
          ? `${base}.${key}`
          : `${base}[${JSON.stringify(key)}]`;
      }
      return null;
    }
    default: {
      return null;
    }
  }
}

function literalValue(expr: Expr): { value: FilterLiteral } | null {
  return expr.kind === "literal" ? { value: expr.value } : null;
}

const COMPARISON_TO_OPERATOR: Record<string, FilterOperator> = {
  "==": "equals",
  "!=": "not_equals",
  "<": "lt",
  "<=": "lte",
  ">": "gt",
  ">=": "gte",
};

/** Match a single, non-compound condition node. */
function matchCondition(expr: Expr): FilterCondition | null {
  // `field <op> literal`
  if (expr.kind === "binary" && expr.op in COMPARISON_TO_OPERATOR) {
    const field = fieldRef(expr.left);
    const literal = literalValue(expr.right);
    if (field === null || literal === null) return null;
    return {
      field,
      operator: COMPARISON_TO_OPERATOR[expr.op]!,
      value: literal.value,
    };
  }
  // `field | contains(literal)`
  if (expr.kind === "pipe") {
    return matchContains(expr, "contains");
  }
  if (expr.kind === "unary") {
    // `!(field | contains(literal))`
    if (expr.operand.kind === "pipe") {
      return matchContains(expr.operand, "not_contains");
    }
    // `!field`
    const field = fieldRef(expr.operand);
    return field === null ? null : { field, operator: "is_not_set" };
  }
  // bare `field`
  const field = fieldRef(expr);
  if (field !== null) return { field, operator: "is_set" };
  // A parenthesized multi-value group nested inside the other combinator.
  return matchMultiValue(expr);
}

function matchContains(
  expr: Extract<Expr, { kind: "pipe" }>,
  operator: "contains" | "not_contains",
): FilterCondition | null {
  if (expr.filter !== "contains" || expr.args.length !== 1) return null;
  const field = fieldRef(expr.value);
  const literal = literalValue(expr.args[0]!);
  if (field === null || literal === null) return null;
  return { field, operator, value: literal.value };
}

/** Flatten a left-associative chain of one logical operator. */
function flattenChain(expr: Expr, op: "&&" | "||"): Expr[] {
  if (expr.kind === "binary" && expr.op === op) {
    return [...flattenChain(expr.left, op), ...flattenChain(expr.right, op)];
  }
  return [expr];
}

/**
 * `a == 1 || a == 2` → `in`, `a != 1 && a != 2` → `not_in` (same field, ≥2
 * literal operands).
 */
function matchMultiValue(expr: Expr): FilterCondition | null {
  if (expr.kind !== "binary" || (expr.op !== "||" && expr.op !== "&&")) {
    return null;
  }
  const parts = flattenChain(expr, expr.op).map((p) => matchCondition(p));
  const expected = expr.op === "||" ? "equals" : "not_equals";
  const merged = mergeRuns(parts, expected);
  if (merged === null || merged.length !== 1) return null;
  return merged[0]!;
}

/**
 * Merge consecutive same-field `equals` (under ANY) / `not_equals` (under
 * ALL) rows into one `in` / `not_in` row. Returns null if any part failed
 * to match.
 */
function mergeRuns(
  parts: Array<FilterCondition | null>,
  mergeable: "equals" | "not_equals",
): FilterCondition[] | null {
  const out: FilterCondition[] = [];
  const multiOp = mergeable === "equals" ? "in" : "not_in";
  for (const part of parts) {
    if (part === null) return null;
    const prev = out.at(-1);
    if (
      part.operator === mergeable &&
      prev &&
      prev.field === part.field &&
      (prev.operator === mergeable || prev.operator === multiOp)
    ) {
      const prevValues =
        prev.operator === multiOp ? (prev.values ?? []) : [prev.value ?? null];
      out[out.length - 1] = {
        field: prev.field,
        operator: multiOp,
        values: [...prevValues, part.value ?? null],
      };
      continue;
    }
    out.push(part);
  }
  return out;
}

/**
 * Parse a stored filter expression into the builder model. Returns
 * `{ ok: false }` (with a reason for the UI) whenever the expression uses
 * something the builder can't represent - the caller then keeps the raw
 * editor so the filter is preserved verbatim.
 */
export function parseFilterExpression(source: string): ParseFilterResult {
  if (source.trim() === "") return { ok: true, model: EMPTY_FILTER_MODEL };
  let root: Expr;
  try {
    root = parseCondition(source).root;
  } catch (error) {
    return { ok: false, reason: extractErrorMessage(error) };
  }

  const unsupported = {
    ok: false as const,
    reason:
      "This filter uses expressions the builder can't show (e.g. nested groups or comparing two fields). Edit it as a raw expression.",
  };

  const combinator: "and" | "or" =
    root.kind === "binary" && root.op === "||" ? "or" : "and";
  const op = combinator === "and" ? "&&" : "||";
  const parts = flattenChain(root, op).map((p) => matchCondition(p));
  const conditions = mergeRuns(
    parts,
    combinator === "or" ? "equals" : "not_equals",
  );
  if (conditions === null) return unsupported;
  return {
    ok: true,
    model: {
      // A single row has no meaningful combinator; normalise to ALL.
      combinator: conditions.length > 1 ? combinator : "and",
      conditions,
    },
  };
}

// ─── Row editing helpers (pure, used by the builder UI) ──────────────────

/** A fresh, incomplete row - the field picker opens on it immediately. */
export function newFilterCondition(): FilterCondition {
  return { field: "", operator: "equals" };
}

/**
 * Re-point a row at a new field. When the field's value kind changes, an
 * operator that no longer applies falls back to the kind's first operator
 * and the operand(s) are cleared (an enum member of one field is
 * meaningless for another). Same-kind changes keep what the user entered.
 */
export function applyFieldChange(args: {
  condition: FilterCondition;
  field: string;
  previousKind: FieldValueKind | undefined;
  nextKind: FieldValueKind | undefined;
}): FilterCondition {
  const { condition, field, previousKind, nextKind } = args;
  if (previousKind === nextKind) return { ...condition, field };
  const allowed = operatorsForKind(nextKind);
  const operator = allowed.includes(condition.operator)
    ? condition.operator
    : allowed[0]!;
  return { field, operator };
}

/**
 * Switch a row's operator, carrying the operand across arities where it
 * makes sense (single <-> multi keeps the first / only value).
 */
export function applyOperatorChange(args: {
  condition: FilterCondition;
  operator: FilterOperator;
}): FilterCondition {
  const { condition, operator } = args;
  const from = OPERATOR_META[condition.operator].arity;
  const to = OPERATOR_META[operator].arity;
  const base = { field: condition.field, operator };
  if (to === "none") return base;
  if (from === to) {
    return to === "multi"
      ? { ...base, values: condition.values ?? [] }
      : { ...base, value: condition.value };
  }
  if (to === "multi") {
    return {
      ...base,
      values: condition.value === undefined ? [] : [condition.value],
    };
  }
  // multi / none -> single
  const first = condition.values?.[0];
  return first === undefined ? base : { ...base, value: first };
}

/**
 * Turn free-text value input into a literal for the field's kind. Numbers
 * stay numbers for numeric fields (an unparseable entry is kept as text so
 * the user sees what they typed); everything else is a string.
 */
export function coerceTextValue(args: {
  text: string;
  kind: FieldValueKind | undefined;
}): FilterLiteral | undefined {
  const { text, kind } = args;
  if (kind === "number") {
    if (text.trim() === "") return undefined;
    const n = Number(text);
    return Number.isFinite(n) ? n : text;
  }
  return text;
}
