import { resolveRoute } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend";
import type { SystemFailingItem } from "@checkstack/catalog-common";
import { anomalyAccess } from "@checkstack/anomaly-common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";

export const ANOMALY_HUB_SOURCE_ID = "anomaly";

/** The fields of an anomaly row the hub reads (dates as ISO strings). */
export interface HubAnomalyRow {
  id: string;
  systemId: string;
  configurationId: string;
  fieldPath: string;
  direction: string;
  observedValue: string;
  baselineValue: number | null;
  startedAt: string;
  confirmedAt: string | null;
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/**
 * Pure: confirmed, unsuppressed anomalies as failing items (`degraded`: an
 * anomaly says a metric left its normal band, not that the system is down).
 */
export function buildAnomalyFailing({
  rows,
}: {
  rows: HubAnomalyRow[];
}): SystemFailingItem[] {
  return rows.map((row) => ({
    sourceId: ANOMALY_HUB_SOURCE_ID,
    kind: "anomaly",
    id: row.id,
    name: `Unusual ${row.fieldPath}`,
    status: "degraded",
    since: new Date(row.confirmedAt ?? row.startedAt),
    locations: null,
    lastResult:
      row.baselineValue === null
        ? `Observed ${row.observedValue}`
        : `Observed ${row.observedValue}, usually ${formatNumber(row.baselineValue)}`,
    lastResultAt: null,
    href: resolveRoute(healthcheckRoutes.routes.historyDetail, {
      systemId: row.systemId,
      configurationId: row.configurationId,
    }),
  }));
}

/**
 * The anomaly plugin's system hub contributor: active (confirmed, not
 * suppressed) anomalies. Gated like `anomaly.getAnomalies` (`feed.read` for
 * this system, idParam semantics); reads the shared `anomalies` table through
 * the indexed per-system query of that endpoint.
 */
export function createAnomalyHubContributor({
  listActiveAnomalies,
}: {
  listActiveAnomalies: (params: {
    systemId: string;
    environmentId: string | null;
  }) => Promise<HubAnomalyRow[]>;
}): SystemHubContributor {
  return {
    sourceId: ANOMALY_HUB_SOURCE_ID,
    access: { kind: "system", rule: anomalyAccess.feed.read },
    readSituation: async ({ systemId, environmentId }) => ({
      accessible: true,
      value: {
        failing: buildAnomalyFailing({
          rows: await listActiveAnomalies({ systemId, environmentId }),
        }),
      },
    }),
  };
}
