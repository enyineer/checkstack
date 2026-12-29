import {
  evaluateAssertionSet,
  flattenAssertionSet,
  readAssertionSet,
  type AssertionSet,
  type CollectorResultContract,
  type RuleMatchMode,
  type RuleSeverity,
  type RuleState,
  type RuleValue,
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
/** JSON type of a configured rule value (kept so a display shows 400, not "400"). */
function valueTypeOf(value: RuleValue): "number" | "boolean" | "string" {
  return typeof value === "number" ? "number" : typeof value === "boolean" ? "boolean" : "string";
}

/** The rule's match mode, recorded so a display can say "every value of ...". */
function matchOf(config: { match?: RuleMatchMode; index?: number } | undefined): {
  match?: RuleMatchMode;
  index?: number;
} {
  if (!config?.match) return {};
  return config.match === "index" ? { match: "index", index: config.index ?? 0 } : { match: config.match };
}

export function evaluateCollectorAssertionOutcomes({
  assertions,
  derivedCount = 0,
  result,
  contract,
  settledStates,
}: {
  assertions: unknown;
  /** The first this many rules / groups come from the item's own settings and are marked `derived`. */
  derivedCount?: number;
  result: Record<string, unknown>;
  contract?: Pick<CollectorResultContract, "describeField">;
  /** States a collector decided itself on values it masked, by rule id. */
  settledStates?: Readonly<Record<string, RuleState>>;
}): CollectorAssertionEvaluation {
  const set: AssertionSet = readAssertionSet(assertions);
  const evaluation = evaluateAssertionSet({
    set,
    result,
    describeField: contract ? (field) => contract.describeField(field) : undefined,
    ...(settledStates ? { settledStates } : {}),
  });

  // Severity of each rule: its own (top level) or its group's.
  const severityByRule = new Map<string, RuleSeverity>();
  const derivedIds = new Set(set.slice(0, derivedCount).map((item) => item.id));
  const configById = new Map<string, { match?: RuleMatchMode; index?: number }>();
  for (const { rule, group } of flattenAssertionSet(set)) {
    severityByRule.set(rule.id, group?.severity ?? rule.severity ?? "unhealthy");
    configById.set(rule.id, { match: rule.match, index: rule.index });
  }

  const outcomes: AssertionOutcome[] = evaluation.rules.map((rule) => ({
    key: computeAssertionKey({ assertion: rule }),
    field: rule.field,
    ...(rule.jsonPath?.trim() ? { jsonPath: rule.jsonPath.trim() } : {}),
    operator: rule.operator,
    ...(rule.value === undefined ? {} : { value: String(rule.value), valueType: valueTypeOf(rule.value) }),
    ...matchOf(configById.get(rule.ruleId)),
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
    ...(derivedIds.has(rule.groupId ?? rule.ruleId) ? { derived: true } : {}),
  }));

  const record: CollectorVerdictRecord = {
    verdict: evaluation.verdict,
    decidedBy: evaluation.decidedBy,
    ...(evaluation.summary ? { summary: evaluation.summary } : {}),
    groups: evaluation.groups.map((group) => ({
      ...group,
      ...(derivedIds.has(group.groupId) ? { derived: true } : {}),
    })),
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
