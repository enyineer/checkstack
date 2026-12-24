import type { ClauseDraft } from "./draft";
import {
  evaluate,
  isTruthy,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import { extractErrorMessage } from "@checkstack/common";
import { noNames, type NamedKind, type ReaderName } from "./reader-names";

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
const COMPARISON = /^([A-Za-z_][\w.]*(?:\[\d+\])?) (==|!=|>=|<=|>|<) ("[^"\\]*"|'[^'\\]*'|-?\d+(?:\.\d+)?|true|false)$/;
const PATH = /^[A-Za-z_][\w.]*$/;

/** What a field that holds an id points at: `systemId`, `systemIds[0]`, `environmentId`. */
const NAMED_FIELD = /(?:^|\.)(system|environment)Ids?(?:\[\d+\])?$/;

function namedKindOf(path: string): NamedKind | undefined {
  return NAMED_FIELD.exec(path)?.[1] as NamedKind | undefined;
}

/** `trigger.payload.newStatus` -> `new status`: the last part of a path, as words. */
export function readableValue(path: string): string {
  const kind = namedKindOf(path);
  if (kind) return kind;
  if (!PATH.test(path)) return path;
  return (path.split(".").at(-1) ?? path)
    .replaceAll("_", " ")
    .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase();
}

/**
 * One part of a filter in words ("severity is high"), with the expression it
 * stands for. Anything but a plain comparison stays as the author wrote it.
 * A system or an environment is named, never shown as an id.
 */
export function readableExpression({
  expression,
  names = noNames,
}: {
  expression: string;
  names?: ReaderName;
}): { expression: string; code?: string } {
  const match = COMPARISON.exec(expression.trim());
  if (!match) return { expression };
  const [, path = "", operator = "", literal = ""] = match;
  const field = readableValue(path);
  const text = literal.replaceAll(/^["']|["']$/g, "");
  const kind = namedKindOf(path);
  const value = kind && text !== "" ? names({ kind, id: text }) : text;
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
  clauses: ClauseDraft[];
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
  names = noNames,
}: {
  filter: string;
  scope: Record<string, unknown>;
  filters: FilterRegistry;
  /** Names of the systems and environments the filter mentions. */
  names?: ReaderName;
}): FilterExplanation {
  const context = scope as TemplateContext;
  const evaluateOne = (expression: string): boolean =>
    isTruthy(evaluate(parseCondition(expression), context, { filters }));

  const clauses: ClauseDraft[] = splitTopLevelAnd(filter).map(
    (expression) => {
      const path = LEFT_PATH.exec(expression)?.[1];
      const raw = path === undefined ? undefined : readPath({ path, scope });
      const kind = path === undefined ? undefined : namedKindOf(path);
      const actual =
        path === undefined
          ? undefined
          : kind && typeof raw === "string" && raw !== ""
            ? names({ kind, id: raw })
            : describeValue(raw);
      try {
        return { ...readableExpression({ expression, names }), passed: evaluateOne(expression), actual };
      } catch (error) {
        return { ...readableExpression({ expression, names }), actual, error: extractErrorMessage(error) };
      }
    },
  );

  try {
    return { passed: evaluateOne(filter), clauses };
  } catch (error) {
    return { passed: undefined, error: extractErrorMessage(error), clauses };
  }
}
