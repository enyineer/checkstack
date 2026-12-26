import type { RpcClient } from "@checkstack/backend-api";
import type { DashboardSnapshotReader } from "@checkstack/dashboards-backend-api";
import type { StatusKind } from "@checkstack/common";
import type { TriageCreatorIssueReader } from "@checkstack/triage-common";
import { verdictReason, verdictsFromGroups } from "@checkstack/triage-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  buildHealthStatusFrame,
  buildMetricsFrame,
  clampTargetPoints,
  healthCheckAccess,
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
 * The system's triage verdict and its reason, read AS the link's creator
 * (`readIssues`, narrowed to the sources the creator may read): `verdict` is
 * `null` for only neutral issues, `undefined` when triage did not answer (the
 * health alone then decides, never a false "all clear" of the verdict). The
 * reason names the KIND of the top issue only: a wall screen is anonymous, so
 * an issue's title stays internal.
 */
async function readSystemVerdict({
  readIssues,
  systemId,
}: {
  readIssues: TriageCreatorIssueReader;
  systemId: string;
}): Promise<{ verdict: StatusKind | null | undefined; reason: string | null }> {
  try {
    const groups = await readIssues({ systemIds: [systemId] });
    return {
      verdict: verdictsFromGroups({ groups }).get(systemId) ?? null,
      reason: verdictReason({
        group: groups.find((group) => group.systemId === systemId),
        includeTitle: false,
      }),
    };
  } catch {
    return { verdict: undefined, reason: null };
  }
}

/** The system's display name, or null when the catalog cannot say. */
async function readSystemName({
  rpcClient,
  systemId,
}: {
  rpcClient: RpcClient;
  systemId: string;
}): Promise<string | null> {
  try {
    const system = await rpcClient.forPlugin(CatalogApi).getSystem({ systemId });
    return system?.name ?? null;
  } catch {
    return null;
  }
}

/** `healthcheck.status`: the current status of the system and each check. */
export const healthStatusSnapshotReader: DashboardSnapshotReader<HealthStatusQuery> =
  {
    async read({ query, systemId, readIssues, rpcClient }) {
      const client = rpcClient.forPlugin(HealthCheckApi);
      // The bulk read goes through the system-health status cache.
      const { statuses } = await client.getBulkSystemHealthStatus({
        systemIds: [systemId],
      });
      const response = statuses[systemId];
      if (!response) return { status: "ok", frames: [] };
      // The "System" row is the ONE system status: the triage verdict (open
      // major incident, breaching SLO, ...) combined with the checks' health,
      // like the Systems list and the wall tiles. The verdict is read AS the
      // link's creator (`readIssues`), so an issue from a source the creator
      // may not read never shapes the status or its reason.
      const { verdict, reason } = query.includeSystemRow
        ? await readSystemVerdict({ readIssues, systemId })
        : { verdict: undefined, reason: null };
      // The rolled-up row is labeled with the system's own name. Best effort:
      // a catalog read that fails only falls back to "Overall status".
      const systemName = query.includeSystemRow
        ? await readSystemName({ rpcClient, systemId })
        : null;
      return {
        status: "ok",
        frames: [
          buildHealthStatusFrame({
            response,
            includeSystemRow: query.includeSystemRow,
            verdict,
            verdictReason: reason,
            systemName,
          }),
        ],
      };
    },
  };

/** `healthcheck.metrics`: latency / success rate / run counts over time. */
export const healthMetricsSnapshotReader: DashboardSnapshotReader<HealthMetricsQuery> =
  {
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
