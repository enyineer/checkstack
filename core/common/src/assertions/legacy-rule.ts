/**
 * The comparison rules of Checkstack 0.x, for rules written before 1.0.
 *
 * 1.0 changed what a rule does with a missing or null field, with lists and
 * with numeric text. A check that was healthy yesterday must not alarm because
 * of an upgrade, so a rule whose result could change keeps the old comparison:
 * the upgrade stores `legacyComparison: true` on it (healthcheck migration
 * 0029) and it is evaluated here, exactly as before. Changing the rule's field,
 * path or operator in the editor moves it to the current comparison.
 *
 * Do not "fix" anything in this file: it is a record of how 0.x behaved, pinned
 * by `legacy-rule.test.ts`.
 */
import { checkRulePattern, MAX_PATTERN_INPUT_CHARS } from "./safe-pattern";

/** The operators a 0.x rule could use. */
export const LEGACY_OPERATORS: readonly string[] = [
  "equals", "notEquals", "lessThan", "lessThanOrEqual", "greaterThan", "greaterThanOrEqual",
  "contains", "startsWith", "endsWith", "matches", "isEmpty", "isNotEmpty", "isTrue", "isFalse",
  "includes", "notIncludes", "lengthEquals", "lengthGreaterThan", "lengthLessThan",
  "exists", "notExists",
];

function matchesPattern({ pattern, text }: { pattern: string; text: string }): boolean {
  try {
    const expression = new RegExp(pattern);
    // 0.x tested any pattern against the whole text. A pattern that can
    // backtrack without bound only ever sees the capped input.
    const input = checkRulePattern(pattern) ? text.slice(0, MAX_PATTERN_INPUT_CHARS) : text;
    return expression.test(input);
  } catch {
    return false;
  }
}

/** Whether the 0.x `operator` accepts `actual`. */
export function evaluateLegacyOperator({
  operator,
  actual,
  expected,
}: {
  operator: string;
  actual: unknown;
  expected: unknown;
}): boolean {
  if (operator === "exists") return actual !== undefined && actual !== null;
  if (operator === "notExists") return actual === undefined || actual === null;
  if (operator === "isTrue") return actual === true;
  if (operator === "isFalse") return actual === false;

  if (Array.isArray(actual)) {
    const includes = (): boolean => actual.some((item) => String(item) === String(expected ?? ""));
    switch (operator) {
      case "includes": {
        return includes();
      }
      case "notIncludes": {
        return !includes();
      }
      case "lengthEquals": {
        return actual.length === Number(expected);
      }
      case "lengthGreaterThan": {
        return actual.length > Number(expected);
      }
      case "lengthLessThan": {
        return actual.length < Number(expected);
      }
      case "isEmpty": {
        return actual.length === 0;
      }
      case "isNotEmpty": {
        return actual.length > 0;
      }
    }
  }

  if (operator === "isEmpty" || operator === "isNotEmpty") {
    const empty =
      typeof actual === "object" && actual !== null
        ? Object.keys(actual).length === 0
        : !actual || String(actual).trim() === "";
    return operator === "isEmpty" ? empty : !empty;
  }

  if (operator.startsWith("lessThan") || operator.startsWith("greaterThan")) {
    const left = Number(actual);
    const right = Number(expected);
    if (Number.isNaN(left) || Number.isNaN(right)) return false;
    switch (operator) {
      case "lessThan": {
        return left < right;
      }
      case "lessThanOrEqual": {
        return left <= right;
      }
      case "greaterThan": {
        return left > right;
      }
      case "greaterThanOrEqual": {
        return left >= right;
      }
    }
  }

  const text = String(actual ?? "");
  const wanted = String(expected ?? "");
  switch (operator) {
    case "equals": {
      if (typeof actual === "number" && typeof expected === "number") return actual === expected;
      return actual === expected || text === wanted;
    }
    case "notEquals": {
      return actual !== expected && text !== wanted;
    }
    case "contains": {
      return text.includes(wanted);
    }
    case "startsWith": {
      return text.startsWith(wanted);
    }
    case "endsWith": {
      return text.endsWith(wanted);
    }
    case "matches": {
      return matchesPattern({ pattern: wanted, text });
    }
    default: {
      return false;
    }
  }
}

/** A rule as 0.x stored it. */
interface LegacyRuleShape {
  field: string;
  jsonPath?: string;
  operator: string;
  value?: unknown;
}

/**
 * Whether the result of a 0.x rule could differ under the current comparison.
 * Only `isTrue` / `isFalse` on a plain field cannot: even a numeric comparison
 * differs when the collector reports the number as text (an SNMP value). The SQL
 * of healthcheck migration 0029 applies the same condition;
 * `legacy-rule.test.ts` compares the two engines.
 */
export function needsLegacyComparison({ rule }: { rule: LegacyRuleShape }): boolean {
  if (!LEGACY_OPERATORS.includes(rule.operator)) return false;
  if ((rule.jsonPath ?? "").trim() !== "") return true;
  return rule.operator !== "isTrue" && rule.operator !== "isFalse";
}
