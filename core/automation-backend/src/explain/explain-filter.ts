import {
  evaluate,
  isTruthy,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import type { ExplanationClause } from "@checkstack/automation-common";

/**
 * Split a bare filter expression into its top-level `&&` parts, ignoring `&&`
 * inside quotes or parentheses. `a && (b || c) && d == "x && y"` gives three
 * parts. Used only to EXPLAIN a filter; evaluation always uses the whole
 * expression through the template engine.
 */
export function splitTopLevelAnd(expression: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let current = "";
  for (let i = 0; i < expression.length; i++) {
    const ch = expression[i]!;
    if (quote) {
      current += ch;
      switch (ch) {
        case "\\": {
          current += expression[++i] ?? "";
          break;
        }
        case quote: {
          quote = undefined;
          break;
        }
        default:
      }
      continue;
    }
    if (ch === "&" && depth === 0 && expression[i + 1] === "&") {
      parts.push(current.trim());
      current = "";
      i++;
      continue;
    }
    current += ch;
    switch (ch) {
      case '"':
      case "'": {
        quote = ch;
        break;
      }
      case "(":
      case "[": {
        depth++;
        break;
      }
      case ")":
      case "]": {
        depth--;
        break;
      }
      default:
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

// `\s*(?:!\s*)?` rather than `\s*!?\s*`: two adjacent `\s*` backtrack
// quadratically on a long whitespace run.
const LEFT_PATH = /^\s*(?:!\s*)?([A-Za-z_]\w*(?:\.[A-Za-z_]\w*|\[\d+\])*)/;

/** The value at a dotted path in the scope, or `undefined`. */
function readPath({
  path,
  scope,
}: {
  path: string;
  scope: Record<string, unknown>;
}): unknown {
  let current: unknown = scope;
  for (const segment of path.replaceAll(/\[(\d+)\]/g, ".$1").split(".")) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export function describeValue(value: unknown): string {
  if (value === undefined) return "empty";
  if (value === null || value === "") return "empty";
  if (typeof value === "string") return value;
  return JSON.stringify(value) ?? String(value);
}

const OPERATOR_WORDS: Readonly<Record<string, string>> = {
  "==": "is",
  "!=": "is not",
  ">": "is above",
  ">=": "is at least",
  "<": "is below",
  "<=": "is at most",
};

/** `field op value`: what the condition builder writes for one comparison. */
const COMPARISON = /^([A-Za-z_][\w.]*) (==|!=|>=|<=|>|<) ("[^"\\]*"|'[^'\\]*'|-?\d+(?:\.\d+)?|true|false)$/;
const PATH = /^[A-Za-z_][\w.]*$/;

/** `trigger.payload.newStatus` -> `new status`: the last part of a path, as words. */
export function readableValue(path: string): string {
  if (!PATH.test(path)) return path;
  return (path.split(".").at(-1) ?? path)
    .replaceAll("_", " ")
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase();
}

/**
 * One part of a filter in words ("severity is high"), with the expression it
 * stands for. Anything but a plain comparison stays as the author wrote it.
 */
export function readableExpression(expression: string): { expression: string; code?: string } {
  const match = COMPARISON.exec(expression.trim());
  if (!match) return { expression };
  const [, path = "", operator = "", literal = ""] = match;
  const field = readableValue(path);
  const value = literal.replaceAll(/^["']|["']$/g, "");
  const words =
    literal === "true"
      ? `${field}: ${operator === "==" ? "yes" : "no"}`
      : literal === "false"
        ? `${field}: ${operator === "==" ? "no" : "yes"}`
        : `${field} ${OPERATOR_WORDS[operator]} ${value === "" ? "empty" : value}`;
  return { expression: words, code: expression };
}

export interface FilterExplanation {
  /** `undefined` when the filter itself could not be evaluated. */
  passed: boolean | undefined;
  error?: string;
  clauses: ExplanationClause[];
}

/**
 * Evaluate a bare filter / condition expression against `scope` and break the
 * verdict down per `&&` part, with the ACTUAL value of the field each part
 * reads (e.g. `trigger.payload.severity == "high"` with actual `"low"`).
 */
export function explainFilter({
  filter,
  scope,
  filters,
}: {
  filter: string;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
}): FilterExplanation {
  const context = scope as TemplateContext;
  const evaluateOne = (expression: string): boolean =>
    isTruthy(evaluate(parseCondition(expression), context, { filters }));

  const clauses: ExplanationClause[] = splitTopLevelAnd(filter).map(
    (expression) => {
      const path = LEFT_PATH.exec(expression)?.[1];
      const actual =
        path === undefined
          ? undefined
          : describeValue(readPath({ path, scope }));
      try {
        return { ...readableExpression(expression), passed: evaluateOne(expression), actual };
      } catch (error) {
        return { ...readableExpression(expression), actual, error: extractErrorMessage(error) };
      }
    },
  );

  try {
    return { passed: evaluateOne(filter), clauses };
  } catch (error) {
    return { passed: undefined, error: extractErrorMessage(error), clauses };
  }
}
