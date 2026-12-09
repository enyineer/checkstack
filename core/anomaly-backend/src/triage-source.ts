import { qualifyAccessRuleId, resolveRoute } from "@checkstack/common";
import {
  anomalyAccess,
  deriveAnomalySignals,
  ANOMALY_SIGNAL_SOURCE_ID,
  type AnomalySignalRow,
} from "@checkstack/anomaly-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  healthCheckAccess,
  healthcheckRoutes,
  pluginMetadata as healthcheckMetadata,
} from "@checkstack/healthcheck-common";
import type {
  TriageIssueDraft,
  TriageSeverity,
} from "@checkstack/triage-common";
import type {
  TriageChangeNotifier,
  TriageIssueSource,
} from "@checkstack/triage-backend";

/** The slice of `AnomalyService` the source needs. */
export interface ActiveAnomalyReader {
  getActiveSignalAnomalies(): Promise<AnomalySignalRow[]>;
}

const SEVERITY: Record<string, TriageSeverity> = {
  warn: "warn",
  info: "info",
  error: "error",
};

/**
 * Pure deriver: one triage issue per active (anomaly or suspicious) field of a
 * check and environment, keyed `configurationId:environmentId:fieldPath`.
 * Reuses the dashboard's `deriveAnomalySignals` for label / status / since, and
 * links to the affected check's history (gated on the health-check manage rule,
 * like the dashboard filler).
 */
export function deriveAnomalyTriageDrafts({
  rows,
}: {
  rows: AnomalySignalRow[];
}): TriageIssueDraft[] {
  const linkRule = qualifyAccessRuleId(
    healthcheckMetadata,
    healthCheckAccess.configuration.manage,
  );
  const drafts: TriageIssueDraft[] = [];
  for (const row of rows) {
    const signal = deriveAnomalySignals({ rows: [row] })[row.systemId]?.[0];
    if (!signal) continue;
    const environmentId = row.environmentId ?? null;
    const draft: TriageIssueDraft = {
      systemId: row.systemId,
      dedupeKey: `${row.configurationId}:${environmentId ?? ""}:${row.fieldPath}`,
      kind: "anomaly",
      severity: SEVERITY[signal.tone] ?? "info",
      title: signal.label,
      detail: row.fieldPath,
      since: signal.since ?? null,
      environmentId,
      href: resolveRoute(healthcheckRoutes.routes.historyDetail, {
        systemId: row.systemId,
        configurationId: row.configurationId,
      }),
      accessRule: linkRule,
    };
    if (signal.status) draft.status = signal.status;
    drafts.push(draft);
  }
  return drafts;
}

/**
 * The anomaly triage source: every active, unsuppressed anomaly row from the
 * shared Postgres table. Triage gates it on `anomaly_feed.read` (global rule) or,
 * for a caller without it, on READ access to the anomaly's SYSTEM: anomalies
 * have no grants of their own, so a team role on a system (which covers its
 * anomalies) is what a team-only member's gate resolves.
 */
export function createAnomalyTriageSource({
  service,
  notifier,
}: {
  service: ActiveAnomalyReader;
  notifier?: TriageChangeNotifier;
}): TriageIssueSource {
  return {
    sourceId: ANOMALY_SIGNAL_SOURCE_ID,
    title: "Anomalies",
    kind: "anomaly",
    accessRule: anomalyAccess.feed.read,
    resourceType: catalogResourceTypes.system,
    readAll: async () =>
      deriveAnomalyTriageDrafts({
        rows: await service.getActiveSignalAnomalies(),
      }),
    subscribe: notifier ? (listener) => notifier.subscribe(listener) : undefined,
  };
}
