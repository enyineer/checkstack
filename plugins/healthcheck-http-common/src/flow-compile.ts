/**
 * Compile a flow's per-step assertions into STANDARD collector assertion rules
 * on the flattened result fields, so the stock evaluator, run explanation,
 * problems and anomaly engine grade a flow like any other collector.
 */
import type { AssertionRuleInputSchema } from "@checkstack/common";
import type { z } from "zod";
import type { FlowStep, StepAssertion } from "./flow-model";

type RuleInput = z.input<typeof AssertionRuleInputSchema>;

/** The result field holding every step's raw response (for body and header rules). */
export const FLOW_RESPONSES_FIELD = "responses";

/** The flow-level boolean: every step ran to completion. */
export const FLOW_SUCCESS_FIELD = "success";

/** Flattened result key of a per-step scalar, e.g. `steps.login.statusCode`. */
export function stepResultKey({
  stepId,
  field,
}: {
  stepId: string;
  field:
    | "statusCode"
    | "responseTimeMs"
    | "ok"
    | "skipped"
    | "bodyLength"
    | "bodyTruncated";
}): string {
  return `steps.${stepId}.${field}`;
}

/** Bracket-quote a JSONPath key. */
function quoteKey(key: string): string {
  return `[${JSON.stringify(key)}]`;
}

/**
 * Append a user's JSONPath (`$.data.id`, `$["content-type"]`, `$[0]`) below a
 * base path. A path that does not start with `$` is taken as relative.
 */
function appendPath({ base, path }: { base: string; path: string }): string {
  const trimmed = path.trim();
  if (trimmed === "" || trimmed === "$") return base;
  if (trimmed.startsWith("$")) return `${base}${trimmed.slice(1)}`;
  return trimmed.startsWith(".") || trimmed.startsWith("[")
    ? `${base}${trimmed}`
    : `${base}.${trimmed}`;
}

/** The (field, jsonPath) a step assertion reads in the flat flow result. */
export function locateStepAssertion({
  stepId,
  assertion,
}: {
  stepId: string;
  assertion: Pick<StepAssertion, "field" | "jsonPath">;
}): { field: string; jsonPath?: string } {
  switch (assertion.field) {
    case "statusCode":
    case "responseTimeMs":
    case "ok":
    case "bodyLength": {
      return { field: stepResultKey({ stepId, field: assertion.field }) };
    }
    case "body": {
      // A JSONPath reads the parsed body (`json`); no path reads the text.
      const trimmed = assertion.jsonPath?.trim() ?? "";
      return trimmed === ""
        ? {
            field: FLOW_RESPONSES_FIELD,
            jsonPath: `$${quoteKey(stepId)}${quoteKey("body")}`,
          }
        : {
            field: FLOW_RESPONSES_FIELD,
            jsonPath: appendPath({
              base: `$${quoteKey(stepId)}${quoteKey("json")}`,
              path: trimmed,
            }),
          };
    }
    case "headers": {
      const trimmed = assertion.jsonPath?.trim() ?? "";
      const base = `$${quoteKey(stepId)}${quoteKey("headers")}`;
      return {
        field: FLOW_RESPONSES_FIELD,
        jsonPath: trimmed === "" ? base : appendPath({ base, path: trimmed }),
      };
    }
  }
}

/** The rules of ONE step (what the runner grades right after the step ran). */
export function compileStepRules({ step }: { step: FlowStep }): RuleInput[] {
  const assertions = step.assertions ?? [];
  if (assertions.length === 0) {
    // A step with no checks must still answer 2xx or 3xx.
    return [
      {
        id: `${step.id}:ok`,
        field: stepResultKey({ stepId: step.id, field: "ok" }),
        operator: "isTrue",
        severity: "unhealthy",
      },
    ];
  }
  return assertions.map((assertion, index): RuleInput => {
    const target = locateStepAssertion({ stepId: step.id, assertion });
    return {
      id: `${step.id}:${index}`,
      field: target.field,
      ...(target.jsonPath === undefined ? {} : { jsonPath: target.jsonPath }),
      operator: assertion.operator,
      ...(assertion.value === undefined ? {} : { value: assertion.value }),
      ...(assertion.expectedType === undefined
        ? {}
        : { expectedType: assertion.expectedType }),
      ...(assertion.match === undefined ? {} : { match: assertion.match }),
      ...(assertion.index === undefined ? {} : { index: assertion.index }),
      ...(assertion.optional === undefined ? {} : { optional: assertion.optional }),
      severity: assertion.severity ?? "unhealthy",
    };
  });
}

/**
 * Every rule of a flow, in order: each step's rules (so the first failing step
 * names the run), then the flow-level "every step ran to completion" rule.
 * Steps the run SKIPPED (an earlier step stopped the flow) have no response, so
 * they contribute no rules: the flow-level rule already reports the stop.
 */
export function compileFlowRules({
  steps,
  skippedStepIds = [],
}: {
  steps: ReadonlyArray<FlowStep>;
  skippedStepIds?: ReadonlyArray<string>;
}): RuleInput[] {
  const skipped = new Set(skippedStepIds);
  return [
    ...steps
      .filter((step) => !skipped.has(step.id))
      .flatMap((step) => compileStepRules({ step })),
    {
      id: "flow:success",
      field: FLOW_SUCCESS_FIELD,
      operator: "isTrue",
      severity: "unhealthy",
    },
  ];
}
