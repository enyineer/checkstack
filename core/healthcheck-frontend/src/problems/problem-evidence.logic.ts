import { storedRuleText, type HealthCheckProblemEvidence } from "@checkstack/healthcheck-common";

/** One collector row: the transport error first, then failed assertions. */
export interface EvidenceCollectorRow {
  id: string;
  collectorId: string;
  /** 1-based position among the rows of the SAME collector, only when there are several. */
  ordinal?: number;
  ok: boolean;
  lines: string[];
}

/** Collector rows, failing collectors first. */
export function evidenceCollectorRows({
  evidence,
}: {
  evidence: HealthCheckProblemEvidence;
}): EvidenceCollectorRow[] {
  const rows = evidence.collectors.map((collector) => ({
    id: collector.id,
    collectorId: collector.collectorId,
    ok: collector.ok,
    lines: [...(collector.error ? [collector.error] : []), ...collector.failedAssertions.map((text) => storedRuleText({ text }))],
  }));
  // Several entries of one collector (five metric checks) read alike, so they
  // are numbered in the order the run reported them: "Metric window #2".
  const seen = new Map<string, number>();
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(row.collectorId, (totals.get(row.collectorId) ?? 0) + 1);
  const numbered = rows.map((row): EvidenceCollectorRow => {
    if ((totals.get(row.collectorId) ?? 0) < 2) return row;
    const ordinal = (seen.get(row.collectorId) ?? 0) + 1;
    seen.set(row.collectorId, ordinal);
    return { ...row, ordinal };
  });
  return [...numbered.filter((r) => !r.ok), ...numbered.filter((r) => r.ok)];
}

/** "API on Payments (prod)" / "API on Payments". */
export function evidenceSubject({ evidence }: { evidence: HealthCheckProblemEvidence }): string {
  const env = evidence.environmentName ? ` (${evidence.environmentName})` : "";
  return `${evidence.checkName} on ${evidence.systemName}${env}`;
}
