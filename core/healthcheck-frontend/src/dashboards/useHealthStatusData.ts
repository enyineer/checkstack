import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { usePluginClient } from "@checkstack/frontend-api";
import type {
  DataFrame,
  DataSourceQueryResult,
  DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import { HealthCheckApi } from "../api";
import {
  buildHealthStatusFrame,
  type HealthStatusQuery,
} from "@checkstack/healthcheck-common";

/**
 * Runs a `healthcheck.status` query. Status is "now", so the time range is
 * not an input - but its end moves on every dashboard auto-refresh tick, so
 * it is part of the query key to make refresh refetch.
 */
export function useHealthStatusData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<HealthStatusQuery>): DataSourceQueryResult {
  const client = usePluginClient(HealthCheckApi);
  const { systemId } = context;
  const refreshMs = context.timeRange.to.getTime();

  const { data, isLoading, error } = useQuery({
    // Under the plugin's `[["healthcheck"]]` prefix, so its mutation
    // invalidation also refreshes dashboard panels.
    queryKey: [
      ["healthcheck"],
      "dashboards",
      "systemHealthStatus",
      { systemId, refreshMs },
    ],
    queryFn: () => client.getSystemHealthStatus.call({ systemId }),
    enabled: enabled && systemId !== "",
    placeholderData: keepPreviousData,
  });

  const { includeSystemRow } = query;
  const frames = useMemo<DataFrame[]>(
    () =>
      data
        ? [buildHealthStatusFrame({ response: data, includeSystemRow })]
        : [],
    [data, includeSystemRow],
  );

  return { frames, isLoading, error: error?.message ?? null };
}
