import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mergeReads,
  useGatedQueries,
  usePluginClient,
  type GatedRead,
} from "@checkstack/frontend-api";
import type {
  DataFrame,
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
import { useKeptPreviousRead } from "./useKeptPreviousRead";

interface HistoryResult {
  buckets: MetricBucket[];
}

/**
 * Runs a `healthcheck.metrics` query: one `getAggregatedHistory` call per
 * targeted check (a gated fan-out via `useGatedQueries`), merged into one
 * timeseries frame. A failed or denied read fails (or hides) the panel: it
 * never renders as an empty chart.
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
  const overviewRead = client.getSystemHealthOverview.useGatedQuery(
    { systemId },
    { enabled: active, placeholderData: keepPreviousData },
  );
  const overviewChecks =
    overviewRead.state === "ready" ? overviewRead.data.checks : undefined;

  const checks = useMemo(
    () =>
      resolveTargetChecks({
        configurationId: query.configurationId,
        configurations: (overviewChecks ?? []).map((check) => ({
          id: check.configurationId,
          name: check.configurationName,
        })),
      }),
    [query.configurationId, overviewChecks],
  );

  const startMs = timeRange.from.getTime();
  const endMs = timeRange.to.getTime();
  const targetPoints = clampTargetPoints({ maxDataPoints });
  const { metric, environmentId } = query;

  const history: GatedRead<HistoryResult>[] = useGatedQueries<HistoryResult>({
    reads: HealthCheckApi.contract.getAggregatedHistory,
    gateInput: { systemId },
    enabled: active && overviewRead.state === "ready",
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
      };
    }),
  });

  const merged = mergeReads<unknown, DataFrame[]>({
    reads: [overviewRead, ...history],
    combine: (): DataFrame[] => [
      buildMetricsFrame({
        metric,
        checks: checks.map((check, i) => {
          const read = history[i];
          return {
            configurationId: check.id,
            name: check.name,
            buckets: read?.state === "ready" ? read.data.buckets : [],
          };
        }),
      }),
    ],
  });
  // The panel keeps its last frame while the moving time range refetches.
  return useKeptPreviousRead(merged);
}
