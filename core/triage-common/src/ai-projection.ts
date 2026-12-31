import { GetIssuesOutputSchema, type TriageIssue } from "./schemas";

/** A model-facing issue: what, how bad, since when, how much is folded in. */
interface LeanIssue {
  source: string;
  kind: TriageIssue["kind"];
  severity: TriageIssue["severity"];
  status: TriageIssue["status"];
  title: string;
  /** Human reference such as `INC-208`; pass it to the owning tool. */
  reference?: string;
  detail?: string;
  since?: string;
  environmentId?: string;
  folded?: string;
  causedBySystemId?: string;
  expectedDuringMaintenance?: true;
}

/**
 * Trim `triage.getIssues` (tool `system.issues`) to what an agent needs: per
 * system the name, status and issues, plus acknowledgement and the source
 * coverage. Links, access-rule ids, fingerprints and folded issue ids are UI
 * concerns. Defensive: an unexpected shape is returned unchanged.
 */
export function projectIssuesForModel(output: unknown): unknown {
  const parsed = GetIssuesOutputSchema.safeParse(output);
  if (!parsed.success) return output;
  const data = parsed.data;
  return {
    scope: data.scope,
    systems: data.groups.map((group) => ({
      systemId: group.systemId,
      systemName: group.systemName,
      status: group.status,
      worstSeverity: group.worstSeverity,
      ...(group.since ? { since: group.since } : {}),
      ...(group.ownerTeam ? { ownerTeam: group.ownerTeam.name } : {}),
      ...(group.acknowledgement
        ? {
            acknowledgedBy: group.acknowledgement.byName,
            acknowledgedAt: group.acknowledgement.at,
          }
        : {}),
      ...(group.downstream.length > 0
        ? { affectedDownstream: group.downstream.map((system) => system.systemId) }
        : {}),
      issues: group.issues.map((issue): LeanIssue => {
        const lean: LeanIssue = {
          source: issue.source,
          kind: issue.kind,
          severity: issue.severity,
          status: issue.status,
          title: issue.title,
        };
        if (issue.reference) lean.reference = issue.reference;
        if (issue.detail) lean.detail = issue.detail;
        if (issue.since) lean.since = issue.since;
        if (issue.environmentId) lean.environmentId = issue.environmentId;
        if (issue.foldedCount > 1) {
          lean.folded = `${issue.foldedCount} ${issue.foldedUnit}`;
        }
        if (issue.causedBySystemId) {
          lean.causedBySystemId = issue.causedBySystemId;
        }
        if (issue.expectedDuringMaintenance) {
          lean.expectedDuringMaintenance = true;
        }
        return lean;
      }),
    })),
    totals: data.totals,
    healthySystems: data.healthy.count,
    noDataSystems: data.healthy.noData,
    checkedSources: data.checkedSources,
    inaccessibleSources: data.inaccessibleSources,
    failedSources: data.failedSources,
    ...(data.sourceLabels ? { sourceLabels: data.sourceLabels } : {}),
  };
}
