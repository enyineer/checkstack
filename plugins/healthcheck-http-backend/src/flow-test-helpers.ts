import {
  evaluateAssertionSet,
  normalizeAssertionSet,
} from "@checkstack/common";
import { FlowCollector, type FlowConfig } from "./flow-collector";
import type { HttpTransportClient } from "./transport-client";

/** A flow config with defaults applied, from authored steps. */
export function flowConfig({
  steps,
  timeout = 20_000,
  secretEnv,
}: {
  steps: unknown[];
  timeout?: number;
  secretEnv?: Record<string, string>;
}): FlowConfig {
  return new FlowCollector().config.validate({
    version: 1,
    steps,
    timeout,
    ...(secretEnv ? { secretEnv } : {}),
  });
}

/**
 * Execute the flow collector and grade it the way the platform does: the
 * collector's compiled rules (plus optional stored ones) through the stock
 * evaluator. Returns what a run would store plus the verdict.
 */
export async function runFlowCheck({
  client,
  config,
  secretEnv,
  registered = [],
  extraRules = [],
}: {
  client: HttpTransportClient;
  config: FlowConfig;
  secretEnv?: Record<string, string>;
  registered?: string[];
  extraRules?: unknown[];
}) {
  const collector = new FlowCollector();
  const outcome = await collector.execute({
    config,
    client,
    pluginId: "healthcheck-http",
    ...(secretEnv ? { secretEnv } : {}),
    registerSecretValue: (value) => registered.push(value),
  });
  const rules = [...collector.compileAssertions({ config, result: { ...outcome.result } }), ...extraRules];
  const evaluation = evaluateAssertionSet({
    set: normalizeAssertionSet(rules),
    result: { ...outcome.result },
    describeField: (field) => collector.resultContract.describeField(field),
    settledStates: collector.settledRuleStates({ config, result: { ...outcome.result } }),
  });
  const result: Record<string, unknown> = { ...outcome.result };
  const error =
    typeof outcome.error === "string" ? { message: outcome.error } : outcome.error;
  return {
    result,
    error,
    verdict: evaluation.verdict,
    summary: evaluation.summary,
    evaluation,
  };
}
