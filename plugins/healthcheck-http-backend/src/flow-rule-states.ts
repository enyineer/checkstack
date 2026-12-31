import type { RuleState } from "@checkstack/common";
import type { compileStepRules } from "@checkstack/healthcheck-http-common";
import { z } from "zod";

/** The result field with the states of the step rules (see `settledRuleStates`). */
export const FLOW_RULE_STATES_FIELD = "ruleStates";

type StepRule = ReturnType<typeof compileStepRules>[number];

/** Rule states by {@link ruleStateKey}. */
export type FlowRuleStates = Record<string, RuleState>;

const flowRuleStatesSchema: z.ZodType<FlowRuleStates> = z.record(
  z.string(),
  z.enum(["pass", "fail", "skipped", "error"]),
);

/**
 * A state belongs to the whole rule, not to its id: ids are positions, and the
 * check can be edited between the run and its grading.
 */
export function ruleStateKey({ rule }: { rule: StepRule }): string {
  return JSON.stringify(rule);
}

/** Read the states a run reported for `rules`, by rule id. */
export function readRuleStates({
  text,
  rules,
}: {
  text: unknown;
  rules: ReadonlyArray<StepRule>;
}): Record<string, RuleState> {
  if (typeof text !== "string") return {};
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return {};
  }
  const states = flowRuleStatesSchema.safeParse(json);
  if (!states.success) return {};
  return Object.fromEntries(
    rules.flatMap((rule) => {
      const state = states.data[ruleStateKey({ rule })];
      return state === undefined || rule.id === undefined ? [] : [[rule.id, state]];
    }),
  );
}
