import React from "react";
import { useNavigate } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import { usePagination, usePaginationSync } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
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
 * The Runs tab of the Health checks index: every run across checks, newest
 * first, with full result data. A manager surface - the page only shows the
 * tab to callers with the manage capability (global manage, a team grant on a
 * check, or manage on a system), which is what the backend's handler-side
 * scope of `getDetailedHistory` authorizes.
 */
export const HealthCheckRunsPanel: React.FC = () => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const navigate = useNavigate();
  const pagination = usePagination({ defaultLimit: 25 });
  // Names for the run rows' environment chips, resolved from EVERY
  // environment in the instance so an unassigned-but-existing environment
  // still shows its name.
  const { environmentLabels, isLoading: environmentLabelsLoading } =
    useEnvironmentLabels();

  const { data, isLoading } = healthCheckClient.getDetailedHistory.useQuery({
    limit: pagination.limit,
    offset: pagination.offset,
    sortOrder: "desc",
  });
  usePaginationSync(pagination, data?.total);

  const runs = (data?.runs ?? []) as HealthCheckRunDetailed[];

  return (
    <HealthCheckRunsTable
      runs={runs}
      // Hold the rows until the names resolve: a run whose environment is
      // merely still loading must never flash "Removed environment".
      loading={isLoading || environmentLabelsLoading}
      environmentLabels={environmentLabels}
      showFilterColumns
      pagination={pagination}
      onRowSelect={(run) =>
        navigate(
          resolveRoute(healthcheckRoutes.routes.historyRun, {
            systemId: run.systemId,
            configurationId: run.configurationId,
            runId: run.id,
          }),
        )
      }
    />
  );
};
