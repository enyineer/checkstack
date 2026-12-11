import React from "react";
import { useNavigate } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { QueryErrorState, usePagination, usePaginationSync } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  healthcheckRoutes,
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import {
  HealthCheckRunsTable,
  type HealthCheckRunDetailed,
} from "./HealthCheckRunsTable";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";

/**
 * A run list across checks or of ONE check (`configurationId`), newest first,
 * with full result data. Each row names its health check and system (never
 * their ids). A manager surface - the page only shows it to callers with the
 * manage capability (global manage, a team grant on a check, or manage on a
 * system), which is what the backend's handler-side scope of
 * `getDetailedHistory` authorizes.
 */
export const HealthCheckRunsPanel: React.FC<{
  /** Only the runs of this check (the check's own Runs page). */
  configurationId?: string;
}> = ({ configurationId }) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  const navigate = useNavigate();
  const pagination = usePagination({ defaultLimit: 25 });
  // Names for the run rows' environment chips, resolved from EVERY
  // environment in the instance so an unassigned-but-existing environment
  // still shows its name.
  const { environmentLabels, isLoading: environmentLabelsLoading } =
    useEnvironmentLabels();
  // System names for the System column (the same query, and key, the index
  // page issues: it dedupes).
  // `readyData`: row labels only (a run of an unknown system shows its fallback).
  const systemsQuery = catalogClient.listSystems.useGatedQuery({});
  const systems = readyData(systemsQuery)?.systems;
  const systemNames = React.useMemo(
    () => new Map((systems ?? []).map((system) => [system.id, system.name])),
    [systems],
  );

  const runsQuery = healthCheckClient.getDetailedHistory.useGatedQuery({
    ...(configurationId ? { configurationId } : {}),
    limit: pagination.limit,
    offset: pagination.offset,
    sortOrder: "desc",
  });
  const data = readyData(runsQuery);
  usePaginationSync(pagination, data?.total);

  const runs: HealthCheckRunDetailed[] = data?.runs ?? [];

  if (runsQuery.state === "denied") return null;
  // A failed read is never shown as "No runs yet".
  if (runsQuery.state === "error") {
    return (
      <QueryErrorState
        error={runsQuery.error}
        onRetry={() => void runsQuery.refetch()}
        resource="runs"
      />
    );
  }
  // The rows name their system: a failed systems read is shown, not papered
  // over with placeholder names.
  if (systemsQuery.state === "error") {
    return (
      <QueryErrorState
        error={systemsQuery.error}
        onRetry={() => void systemsQuery.refetch()}
        resource="systems"
      />
    );
  }

  return (
    <HealthCheckRunsTable
      runs={runs}
      // Hold the rows until the names resolve: a run whose environment or
      // system is merely still loading must never flash a wrong label.
      loading={
        runsQuery.state !== "ready" ||
        environmentLabelsLoading ||
        systemsQuery.state === "loading"
      }
      environmentLabels={environmentLabels}
      subjects={{ systemNames, showCheck: configurationId === undefined }}
      pagination={pagination}
      emptyMessage={
        configurationId
          ? "No runs yet. A check runs on the systems it is assigned to, once per interval."
          : "No health check runs found."
      }
      onRowSelect={(run) =>
        navigate(
          resolveRoute(healthcheckRoutes.routes.historyRun, {
            systemId: run.systemId,
            configId: run.configurationId,
            runId: run.id,
          }),
        )
      }
    />
  );
};
