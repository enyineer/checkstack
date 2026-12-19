import type { HealthCheckProblemEvidence } from "@checkstack/healthcheck-common";

/** One collector row: the transport error first, then failed assertions. */
export interface EvidenceCollectorRow {
  id: string;
  collectorId: string;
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
    lines: [...(collector.error ? [collector.error] : []), ...collector.failedAssertions],
  }));
  return [...rows.filter((r) => !r.ok), ...rows.filter((r) => r.ok)];
}

/** "API on Payments (prod)" / "API on Payments". */
export function evidenceSubject({ evidence }: { evidence: HealthCheckProblemEvidence }): string {
  const env = evidence.environmentName ? ` (${evidence.environmentName})` : "";
  return `${evidence.checkName} on ${evidence.systemName}${env}`;
}
