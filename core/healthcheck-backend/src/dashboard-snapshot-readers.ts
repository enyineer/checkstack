import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
import type { RpcClient } from "@checkstack/backend-api";
import type { StatusKind } from "@checkstack/common";
import { TriageApi, verdictsFromGroups } from "@checkstack/triage-common";
import {
  HealthCheckApi,
  buildHealthStatusFrame,
  buildMetricsFrame,
  clampTargetPoints,
  healthCheckAccess,
  healthMetricsDataSourceSpec,
  healthStatusDataSourceSpec,
  resolveTargetChecks,
  type HealthMetricsQuery,
  type HealthStatusQuery,
} from "@checkstack/healthcheck-common";

/**
 * Wall-screen snapshot readers of the health-check dashboard data sources (see
 * `dashboardSnapshotExtensionPoint`). They reuse the frame mapping the
 * frontend uses (`@checkstack/healthcheck-common`), so a wall panel and a
 * signed-in panel draw the same thing.
 *
 * Access: the dashboards plugin has already checked that the link's creator can
 * read the query's system, which is exactly what `getSystemHealthStatus` and
 * `getSystemConfigurations` require. `getAggregatedHistory` is gated per check
 * configuration, so `gate` narrows the configurations to those the creator may
 * read before any history is requested.
 */

/**
 * The system's triage verdict through the trusted client: `null` = only
 * neutral issues, `undefined` = triage did not answer (the health alone then
 * decides, never a false "all clear" of the verdict).
 */
async function readSystemVerdict({
  rpcClient,
  systemId,
}: {
  rpcClient: RpcClient;
  systemId: string;
}): Promise<StatusKind | null | undefined> {
  try {
    const { groups } = await rpcClient.forPlugin(TriageApi).getIssues({
      systemIds: [systemId],
      includeAcknowledged: true,
      includeSnoozed: true,
    });
    return verdictsFromGroups({ groups }).get(systemId) ?? null;
  } catch {
    return undefined;
  }
}

/** `healthcheck.status`: the current status of the system and each check. */
export const healthStatusSnapshotReader: DashboardSnapshotReader<HealthStatusQuery> =
  {
    dataSourceId: healthStatusDataSourceSpec.dataSourceId,
    async read({ query, systemId, rpcClient }) {
      const client = rpcClient.forPlugin(HealthCheckApi);
      // The bulk read goes through the system-health status cache.
      const { statuses } = await client.getBulkSystemHealthStatus({
        systemIds: [systemId],
      });
      const response = statuses[systemId];
      if (!response) return { status: "ok", frames: [] };
      // The "System" row is the ONE system status: the triage verdict (open
      // major incident, breaching SLO, ...) combined with the checks' health,
      // like the Systems list and the wall tiles. A service read sees every
      // source, which is safe: the creator may already read this system, and
      // only the resolved status (no issue detail) is shown.
      const verdict = query.includeSystemRow
        ? await readSystemVerdict({ rpcClient, systemId })
        : undefined;
      return {
        status: "ok",
        frames: [
          buildHealthStatusFrame({
            response,
            includeSystemRow: query.includeSystemRow,
            verdict,
          }),
        ],
      };
    },
  };

/** `healthcheck.metrics`: latency / success rate / run counts over time. */
export const healthMetricsSnapshotReader: DashboardSnapshotReader<HealthMetricsQuery> =
  {
    dataSourceId: healthMetricsDataSourceSpec.dataSourceId,
    async read({ query, systemId, timeRange, maxDataPoints, gate, rpcClient }) {
      const client = rpcClient.forPlugin(HealthCheckApi);
      const configurations = await client.getSystemConfigurations({ systemId });
      const targets = resolveTargetChecks({
        configurationId: query.configurationId,
        configurations,
      });
      const allowedIds = new Set(
        await gate({
          accessRule: healthCheckAccess.status,
          ids: targets.map((check) => check.id),
        }),
      );
      const checks = targets.filter((check) => allowedIds.has(check.id));
      if (targets.length > 0 && checks.length === 0) {
        return { status: "restricted" };
      }
      const targetPoints = clampTargetPoints({ maxDataPoints });
      const histories = await Promise.all(
        checks.map((check) =>
          client.getAggregatedHistory({
            systemId,
            configurationId: check.id,
            startDate: timeRange.from,
            endDate: timeRange.to,
            targetPoints,
            ...(query.environmentId ? { environmentId: query.environmentId } : {}),
          }),
        ),
      );
      return {
        status: "ok",
        frames: [
          buildMetricsFrame({
            metric: query.metric,
            checks: checks.map((check, index) => ({
              configurationId: check.id,
              name: check.name,
              buckets: histories[index]?.buckets ?? [],
            })),
          }),
        ],
      };
    },
  };
