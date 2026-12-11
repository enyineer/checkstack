import {
  defineTriageIssueKind,
  OTHER_TRIAGE_ISSUE_KIND,
  type TriageIssueKind,
  type TriageIssueKindDefinition,
} from "@checkstack/triage-common";

/**
 * Test fixture kinds (tests only). They mirror what the owning plugins
 * contribute, so the aggregation rules can be tested without importing a
 * domain plugin: one kind absorbs another, one demotes another.
 */
export const TEST_KINDS: ReadonlyMap<TriageIssueKind, TriageIssueKindDefinition> = new Map(
  [
    defineTriageIssueKind({ id: "check", label: "Check", reason: "Failing check" }),
    defineTriageIssueKind({
      id: "incident",
      label: "Incident",
      reason: "Open incident",
      primaryActionLabel: "Open incident",
      absorbs: ["check"],
    }),
    defineTriageIssueKind({
      id: "maintenance",
      label: "Maintenance",
      reason: "Maintenance",
      demotes: ["check"],
    }),
    defineTriageIssueKind({ id: "dependency", label: "Dependency", reason: "Dependency problem" }),
    defineTriageIssueKind({ id: "slo", label: "SLO", reason: "SLO" }),
    defineTriageIssueKind({ id: "anomaly", label: "Anomaly", reason: "Anomaly" }),
    defineTriageIssueKind({ id: "log_pattern", label: "Log pattern", reason: "Log alert" }),
    defineTriageIssueKind({ id: "metric", label: "Metric", reason: "Metric alert" }),
    OTHER_TRIAGE_ISSUE_KIND,
  ].map((kind) => [kind.id, kind]),
);

/** The fixture kind with this id (an undeclared id gets a plain kind). */
export function testKind(id: TriageIssueKind): TriageIssueKindDefinition {
  return TEST_KINDS.get(id) ?? { id, label: id, reason: "Issue" };
}
