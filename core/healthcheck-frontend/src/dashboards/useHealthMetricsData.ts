import { useCallback, useMemo } from "react";
import {
  keepPreviousData,
  useQueries,
  type UseQueryResult,
} from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
import type {
  DataSourceQueryResult,
  DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import { HealthCheckApi } from "../api";
import {
  buildMetricsFrame,
  clampTargetPoints,
  resolveTargetChecks,
  type HealthMetricsQuery,
  type MetricBucket,
} from "@checkstack/healthcheck-common";

interface HistoryResult {
  buckets: MetricBucket[];
}

/**
 * Runs a `healthcheck.metrics` query: one `getAggregatedHistory` call per
 * targeted check (fan-out via `useQueries`), merged into one timeseries frame.
 */
export function useHealthMetricsData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<HealthMetricsQuery>): DataSourceQueryResult {
  const client = usePluginClient(HealthCheckApi);
  const { systemId, timeRange, maxDataPoints } = context;
  const active = enabled && systemId !== "";

  // Always loaded: the check list both drives the "all checks" fan-out and
  // names the series of a single selected check. Read from the STATUS-level
  // overview (names and ids only), not `getSystemConfigurations`, so a viewer
  // who may see health status (but not check configuration) can render the
  // chart.
  const overviewQuery = client.getSystemHealthOverview.useQuery(
    { systemId },
    { enabled: active, placeholderData: keepPreviousData },
  );

  const checks = useMemo(
    () =>
      resolveTargetChecks({
        configurationId: query.configurationId,
        configurations: (overviewQuery.data?.checks ?? []).map((check) => ({
          id: check.configurationId,
          name: check.configurationName,
        })),
      }),
    [query.configurationId, overviewQuery.data],
  );

  const startMs = timeRange.from.getTime();
  const endMs = timeRange.to.getTime();
  const targetPoints = clampTargetPoints({ maxDataPoints });
  const { metric, environmentId } = query;

  const combine = useCallback(
    (results: Array<UseQueryResult<HistoryResult>>) => {
      const frame = buildMetricsFrame({
        metric,
        checks: checks.map((check, i) => ({
          configurationId: check.id,
          name: check.name,
          buckets: results[i]?.data?.buckets ?? [],
        })),
      });
      return {
        frame,
        isLoading: results.some((r) => r.isLoading),
        error: results.find((r) => r.error)?.error?.message ?? null,
      };
    },
    [checks, metric],
  );

  const history = useQueries({
    queries: checks.map((check) => {
      const input = {
        systemId,
        configurationId: check.id,
        startDate: new Date(startMs),
        endDate: new Date(endMs),
        targetPoints,
        ...(environmentId ? { environmentId } : {}),
      };
      return {
        // Under the plugin's `[["healthcheck"]]` prefix, so its mutation
        // invalidation also refreshes dashboard panels.
        queryKey: [
          ["healthcheck"],
          "dashboards",
          "aggregatedHistory",
          {
            systemId,
            configurationId: check.id,
            startMs,
            endMs,
            targetPoints,
            environmentId: environmentId ?? null,
          },
        ],
        queryFn: () => client.getAggregatedHistory.call(input),
        enabled: active,
        placeholderData: keepPreviousData,
      };
    }),
    combine,
  });

  const frames = useMemo(() => [history.frame], [history.frame]);

  return {
    frames,
    isLoading: overviewQuery.isLoading || history.isLoading,
    error: overviewQuery.error?.message ?? history.error,
  };
}
