import type {
  TriageScopeProvider,
  TriageScopeResolution,
} from "@checkstack/triage-backend-api";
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
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "check", label: "Check", reason: "Failing check", canReportDown: true }),
    defineTriageIssueKind({
      plugin: { pluginId: "test" },
      id: "incident",
      label: "Incident",
      reason: "Open incident",
      primaryActionLabel: "Open incident",
      absorbs: ["test.check"],
      canReportDown: true,
      spansSystems: true,
    }),
    defineTriageIssueKind({
      plugin: { pluginId: "test" },
      id: "maintenance",
      label: "Maintenance",
      reason: "Maintenance",
      demotes: ["test.check"],
      demotedStatus: "maintenance",
    }),
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "dependency", label: "Dependency", reason: "Dependency problem" }),
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "slo", label: "SLO", reason: "SLO" }),
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "anomaly", label: "Anomaly", reason: "Anomaly" }),
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "log_pattern", label: "Log pattern", reason: "Log alert" }),
    defineTriageIssueKind({ plugin: { pluginId: "test" }, id: "metric", label: "Metric", reason: "Metric alert" }),
    OTHER_TRIAGE_ISSUE_KIND,
  ].map((kind) => [kind.id, kind]),
);

/** The fixture kind with this id (an undeclared id gets a plain kind). */
export function testKind(id: TriageIssueKind): TriageIssueKindDefinition {
  return (
    TEST_KINDS.get(id) ??
    TEST_KINDS.get(`test.${id}`) ?? { id, label: id, reason: "Issue" }
  );
}

/** A scope resolution from the ids a test lists (`null` = the scope does not apply). */
export function resolution(
  systemIds: string[] | null,
): TriageScopeResolution {
  return systemIds === null
    ? { kind: "unavailable" }
    : { kind: "systems", systemIds };
}

/** A scope provider with the words every provider must carry. */
export function testScope({
  scope,
  resolveSystemIds,
  defaultCandidate = false,
}: {
  scope: string;
  resolveSystemIds: TriageScopeProvider["resolveSystemIds"];
  defaultCandidate?: boolean;
}): TriageScopeProvider {
  return {
    id: scope,
    label: scope,
    summary: `Showing ${scope}`,
    defaultCandidate,
    resolveSystemIds,
  };
}
