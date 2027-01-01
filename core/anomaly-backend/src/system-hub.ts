import { resolveRoute } from "@checkstack/common";
import type { SystemHubContributor } from "@checkstack/catalog-backend-api";
import type { SystemFailingItem } from "@checkstack/catalog-common";
import {
  anomalyAccess,
  describeAnomalyReading,
  parseFieldPath,
} from "@checkstack/anomaly-common";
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
    name: `${parseFieldPath(row.fieldPath).label} is unusual`,
    status: "degraded",
    since: new Date(row.confirmedAt ?? row.startedAt),
    locations: null,
    lastResult: describeAnomalyReading({
      fieldPath: row.fieldPath,
      observedValue: row.observedValue,
      baselineValue: row.baselineValue,
    }).slice(0, 200),
    lastResultAt: null,
    href: resolveRoute(healthcheckRoutes.routes.historyDetail, {
      systemId: row.systemId,
      configId: row.configurationId,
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
    id: ANOMALY_HUB_SOURCE_ID,
    label: "anomalies",
    feedsReach: false,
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
