import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend";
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
      return {
        status: "ok",
        frames: [
          buildHealthStatusFrame({
            response,
            includeSystemRow: query.includeSystemRow,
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
