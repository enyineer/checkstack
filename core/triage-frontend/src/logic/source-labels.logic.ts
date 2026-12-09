/**
 * Readable names for the triage source ids Home reports as "not checked".
 *
 * TODO(access-redesign): `getIssues` is gaining a human label per inaccessible
 * source; switch `CoverageNote` to it and delete this table (ids from plugins
 * this package cannot import stay readable through the fallback below).
 */
const SOURCE_TITLES: Readonly<Record<string, string>> = {
  anomaly: "Anomalies",
  automation: "Automation runs",
  catalog: "On-call contacts",
  dependency: "Dependency problems",
  gitops: "GitOps sync",
  healthcheck: "Health checks",
  incident: "Incidents",
  logstream: "Log streams",
  maintenance: "Maintenance",
  metricstream: "Metric streams",
  slo: "SLOs",
  "status-page": "Status pages",
  tracestream: "Trace streams",
  triage: "Follow-ups",
};

/** `my-source_id` -> `My source id`: the fallback for an unmapped id. */
function humanize({ sourceId }: { sourceId: string }): string {
  const words = sourceId.replaceAll(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The readable title of one triage source id. */
export function sourceTitle({ sourceId }: { sourceId: string }): string {
  return SOURCE_TITLES[sourceId] ?? humanize({ sourceId });
}

/** A comma-separated list of readable source titles, in the given order. */
export function sourceTitles({ sourceIds }: { sourceIds: string[] }): string {
  return sourceIds.map((sourceId) => sourceTitle({ sourceId })).join(", ");
}
