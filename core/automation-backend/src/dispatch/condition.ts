/**
 * Condition evaluation for the dispatch engine.
 *
 * Conditions come in several shapes from the schema:
 *
 *   - A template string returning truthy/falsy.
 *   - A combinator object — `{ and: [...] }`, `{ or: [...] }`, or
 *     `{ not: condition }` — recursing into nested conditions.
 *   - A structured variant — `{ numeric_state }`, `{ time }`, `{ state }`,
 *     `{ outcome }` (reads the snapshot `enrichScopeWithOutcomes` folded
 *     into `scope.outcomes`; see outcomes/outcome-condition-inspect.ts).
 *
 * All forms eval against the current dispatch scope through the shared
 * template engine. Structured variants additionally compute a fresh `now`
 * per evaluation (the `time` variant) rather than reading scope `now`.
 */
import {
  evaluateBoolean,
  parseCondition,
  type FilterRegistry,
  type TemplateContext,
} from "@checkstack/template-engine";
import type {
  Condition,
  NumericStateCondition,
  OutcomeCondition,
  StateCondition,
  TimeCondition,
} from "@checkstack/automation-common";
import { evaluateOutcomeCondition } from "../outcomes/outcome-condition-inspect";

import {
  evaluateNumericStateCondition,
  evaluateStateCondition,
  evaluateTimeCondition,
} from "./structured-conditions";

/**
 * A condition narrowed to its shape. Shared by `evaluateCondition` and the
 * explainer (`explain/explain-condition.ts`) so both dispatch on the same
 * branches in the same order.
 */
export type ClassifiedCondition =
  | { kind: "text"; expression: string }
  | { kind: "and"; children: readonly Condition[] }
  | { kind: "or"; children: readonly Condition[] }
  | { kind: "not"; child: Condition }
  | { kind: "numeric_state"; condition: NumericStateCondition }
  | { kind: "time"; condition: TimeCondition }
  | { kind: "state"; condition: StateCondition }
  | { kind: "outcome"; condition: OutcomeCondition };

export function classifyCondition(condition: Condition): ClassifiedCondition {
  if (typeof condition === "string") {
    return { kind: "text", expression: condition };
  }
  if ("and" in condition) return { kind: "and", children: condition.and };
  if ("or" in condition) return { kind: "or", children: condition.or };
  if ("not" in condition) return { kind: "not", child: condition.not };
  if ("numeric_state" in condition) {
    return { kind: "numeric_state", condition };
  }
  if ("time" in condition) return { kind: "time", condition };
  if ("outcome" in condition) return { kind: "outcome", condition };
  return { kind: "state", condition };
}

/**
 * Evaluate a condition to boolean.
 *
 * Pure functions of the scope — no side effects, no async work. Throws
 * if a template fails to parse; callers convert that to a step failure.
 *
 * `options.now` pins the clock a `time` condition reads (a condition step
 * records it so the explanation uses the same instant); default: a fresh
 * `new Date()` per time leaf.
 */
export function evaluateCondition(
  condition: Condition,
  context: TemplateContext,
  filters: FilterRegistry,
  options: { now?: Date } = {},
): boolean {
  const node = classifyCondition(condition);
  switch (node.kind) {
    case "text": {
      return evaluateBoolean(parseCondition(node.expression), context, {
        filters,
      });
    }
    case "and": {
      return node.children.every((c) => evaluateCondition(c, context, filters, options));
    }
    case "or": {
      return node.children.some((c) => evaluateCondition(c, context, filters, options));
    }
    case "not": {
      return !evaluateCondition(node.child, context, filters, options);
    }
    case "numeric_state": {
      return evaluateNumericStateCondition(node.condition, context, filters);
    }
    case "time": {
      // Fresh `now` per evaluation (constraint 7) — time-of-day gating must
      // never read the frozen scope timestamp.
      return evaluateTimeCondition(node.condition, options.now ?? new Date());
    }
    case "state": {
      return evaluateStateCondition(node.condition, context);
    }
    case "outcome": {
      // Reads the pre-resolved `scope.outcomes` snapshot; throws when it is
      // missing or could not be resolved (fail closed, never a guess).
      return evaluateOutcomeCondition(node.condition, context, options.now);
    }
  }
}

/**
 * Evaluate every condition in a list. Returns the first failing
 * condition's index (or `-1` when all pass) so the caller can log which
 * gate rejected the run.
 */
export function evaluateAllConditions(
  conditions: ReadonlyArray<Condition>,
  context: TemplateContext,
  filters: FilterRegistry,
): number {
  for (const [i, condition] of conditions.entries()) {
    if (!evaluateCondition(condition, context, filters)) return i;
  }
  return -1;
}
