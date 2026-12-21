import { useMemo } from "react";
import { keepPreviousData } from "@tanstack/react-query";
import {
  mapRead,
  readyData,
  useGatedCustomQuery,
  usePluginClient,
} from "@checkstack/frontend-api";
import type {
  DataFrame,
  DataSourceQueryResult,
  DataSourceUseQueryDataArgs,
} from "@checkstack/dashboards-common";
import {
  TriageApi,
  verdictReason,
  verdictsFromGroups,
} from "@checkstack/triage-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { HealthCheckApi } from "../api";
import { useKeptPreviousRead } from "./useKeptPreviousRead";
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
  const catalogClient = usePluginClient(CatalogApi);
  const { systemId } = context;
  const refreshMs = context.timeRange.to.getTime();
  const { includeSystemRow } = query;

  // Gated on the status read itself (system read on `systemId`); the panel
  // keeps its last frame while an auto-refresh tick loads.
  const statusRead = useKeptPreviousRead(
    useGatedCustomQuery({
      reads: HealthCheckApi.contract.getSystemHealthStatus,
      gateInput: { systemId },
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
    }),
  );

  // The verdict is optional: a caller who may not read the triage queue gets
  // the checks' rollup on the "System" row (as before). A FAILED verdict read
  // fails the panel, so a verdict that would say "down" is never replaced by
  // the checks' "up".
  const issuesRead = triageClient.getIssues.useGatedQuery(
    {
      systemIds: [systemId],
      includeAcknowledged: true,
      includeSnoozed: true,
    },
    {
      enabled: enabled && systemId !== "" && includeSystemRow,
      placeholderData: keepPreviousData,
    },
  );
  const issues = readyData(issuesRead);

  // The rolled-up row is labeled with the system's own name. Best effort: it
  // never blocks or fails the panel, the label just falls back.
  const systemRead = catalogClient.getSystem.useGatedQuery(
    { systemId },
    { enabled: enabled && systemId !== "" && includeSystemRow },
  );
  const systemName = readyData(systemRead)?.name ?? null;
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

  const verdictFailed = includeSystemRow && issuesRead.state === "error";
  const verdictLoading = includeSystemRow && issuesRead.state === "loading";
  return useMemo<DataSourceQueryResult>(() => {
    const controls = {
      refetch: () => Promise.all([statusRead.refetch(), issuesRead.refetch()]),
      isFetching: statusRead.isFetching || issuesRead.isFetching,
      allowed: statusRead.allowed,
      accessLoading: statusRead.accessLoading,
    };
    if (verdictFailed && issuesRead.state === "error") {
      return { ...controls, state: "error", error: issuesRead.error };
    }
    if (verdictLoading && statusRead.state === "ready") {
      return { ...controls, state: "loading" };
    }
    return mapRead(statusRead, (response): DataFrame[] => [
      buildHealthStatusFrame({
        response,
        includeSystemRow,
        verdict,
        verdictReason: reason,
        systemName,
      }),
    ]);
  }, [
    statusRead,
    issuesRead,
    verdictFailed,
    verdictLoading,
    includeSystemRow,
    verdict,
    reason,
    systemName,
  ]);
}
