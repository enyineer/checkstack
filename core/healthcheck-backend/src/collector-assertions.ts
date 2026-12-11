import {
  evaluateAssertionSet,
  flattenAssertionSet,
  readAssertionSet,
  type AssertionSet,
  type CollectorResultContract,
  type RuleSeverity,
} from "@checkstack/common";
import {
  computeAssertionKey,
  truncateActual,
  type AssertionOutcome,
  type CollectorVerdictRecord,
} from "@checkstack/healthcheck-common";

/** Everything one collector's assertion set produced on one run. */
export interface CollectorAssertionEvaluation {
  /** One structured outcome per rule (group members included), in order. */
  outcomes: AssertionOutcome[];
  /** The collector's verdict: worst failing severity, or healthy. */
  verdict: CollectorVerdictRecord["verdict"];
  /** Stored as the collector entry's `_verdict`. */
  record: CollectorVerdictRecord;
  /**
   * The deciding failure's message (stored as `_assertionFailed`, which the
   * run's message and older readers use). Undefined when healthy.
   */
  firstFailureMessage?: string;
}

/**
 * Evaluate a collector's stored assertion set (model v2, or a legacy flat
 * list read as an All-of set) against its result. Labels and units come from
 * the collector's result contract, so messages read "Response time should be
 * less than 500 ms, but was 812 ms" rather than internal field names.
 *
 * A rule never fails the COLLECTOR: transport failure is decided before this
 * runs. The returned verdict is the worst failing severity (degraded or
 * unhealthy).
 */
export function evaluateCollectorAssertionOutcomes({
  assertions,
  result,
  contract,
}: {
  assertions: unknown;
  result: Record<string, unknown>;
  contract?: Pick<CollectorResultContract, "describeField">;
}): CollectorAssertionEvaluation {
  const set: AssertionSet = readAssertionSet(assertions);
  const evaluation = evaluateAssertionSet({
    set,
    result,
    describeField: contract ? (field) => contract.describeField(field) : undefined,
  });

  // Severity of each rule: its own (top level) or its group's.
  const severityByRule = new Map<string, RuleSeverity>();
  for (const { rule, group } of flattenAssertionSet(set)) {
    severityByRule.set(rule.id, group?.severity ?? rule.severity ?? "unhealthy");
  }

  const outcomes: AssertionOutcome[] = evaluation.rules.map((rule) => ({
    key: computeAssertionKey({ assertion: rule }),
    field: rule.field,
    ...(rule.jsonPath?.trim() ? { jsonPath: rule.jsonPath.trim() } : {}),
    operator: rule.operator,
    ...(rule.value === undefined ? {} : { value: String(rule.value) }),
    passed: rule.state === "pass",
    ...(rule.actual === undefined
      ? {}
      : { actual: truncateActual({ value: rule.actual }) }),
    ...(rule.message ? { message: rule.message } : {}),
    ruleId: rule.ruleId,
    ...(rule.groupId ? { groupId: rule.groupId } : {}),
    state: rule.state,
    ...(rule.reason ? { reason: rule.reason } : {}),
    ...(rule.actualType ? { actualType: rule.actualType } : {}),
    ...(rule.actualPath ? { actualPath: rule.actualPath } : {}),
    severity: severityByRule.get(rule.ruleId) ?? "unhealthy",
  }));

  const record: CollectorVerdictRecord = {
    verdict: evaluation.verdict,
    decidedBy: evaluation.decidedBy,
    ...(evaluation.summary ? { summary: evaluation.summary } : {}),
    groups: evaluation.groups.map((group) => ({ ...group })),
  };

  return {
    outcomes,
    verdict: evaluation.verdict,
    record,
    ...(evaluation.verdict === "healthy"
      ? {}
      : { firstFailureMessage: evaluation.summary ?? "Assertion failed" }),
  };
}
