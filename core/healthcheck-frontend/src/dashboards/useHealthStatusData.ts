import { useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import type {
  DataFrame,
  DataSourceQueryResult,
  DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  TriageApi,
  triageContract,
  verdictReason,
  verdictsFromGroups,
} from "@checkstack/triage-common";
import { HealthCheckApi } from "../api";
import {
  buildHealthStatusFrame,
  type HealthStatusQuery,
} from "@checkstack/healthcheck-common";

/**
 * Runs a `healthcheck.status` query. Status is "now", so the time range is
 * not an input - but its end moves on every dashboard auto-refresh tick, so
 * it is part of the query key to make refresh refetch.
 *
 * The rolled-up "System" row is the ONE system status (the triage verdict
 * combined with the checks' health), so a system an open major incident takes
 * down is down here even when every check passes. The check rows stay
 * per-check. The verdict is read only when that row is shown, with the same
 * query key for every panel of the same system.
 */
export function useHealthStatusData({
  query,
  context,
  enabled,
}: DataSourceUseQueryDataArgs<HealthStatusQuery>): DataSourceQueryResult {
  const client = usePluginClient(HealthCheckApi);
  const triageClient = usePluginClient(TriageApi);
  const accessApi = useApi(accessApiRef);
  const triageRead = accessApi.useProcedureAccess(triageContract.getIssues);
  const { systemId } = context;
  const refreshMs = context.timeRange.to.getTime();
  const { includeSystemRow } = query;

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

  const { data: issues } = triageClient.getIssues.useQuery(
    {
      systemIds: [systemId],
      includeAcknowledged: true,
      includeSnoozed: true,
    },
    {
      enabled:
        enabled && systemId !== "" && includeSystemRow && triageRead.allowed,
      placeholderData: keepPreviousData,
    },
  );
  const verdict = useMemo(
    () =>
      issues
        ? (verdictsFromGroups({ groups: issues.groups }).get(systemId) ?? null)
        : undefined,
    [issues, systemId],
  );

  // Why the verdict is what it is (the worst issue), shown on the "System" row
  // when the verdict, not the checks, decided the status.
  const reason = useMemo(
    () =>
      verdictReason({
        group: issues?.groups.find((group) => group.systemId === systemId),
        includeTitle: true,
      }),
    [issues, systemId],
  );

  const frames = useMemo<DataFrame[]>(
    () =>
      data
        ? [
            buildHealthStatusFrame({
              response: data,
              includeSystemRow,
              verdict,
              verdictReason: reason,
            }),
          ]
        : [],
    [data, includeSystemRow, verdict, reason],
  );

  return { frames, isLoading, error: error?.message ?? null };
}
