import React, { useMemo } from "react";
import {
  accessApiRef,
  useApi,
  useGlobalScope,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  countFailingChecks,
  rollupByCheck,
} from "../pages/healthChecksIndex.logic";

/**
 * Count on the Monitors landing card for Health checks: how many checks are
 * Down on at least one system in the selected environment. Uses the same
 * reads (and query keys) as the Health checks index - the systems list and
 * one bulk status matrix - so opening the page afterwards is instant.
 * Renders nothing while loading or when the caller cannot read status.
 */
export const HealthCheckLandingStat: React.FC = () => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const catalogClient = usePluginClient(CatalogApi);
  const scope = useGlobalScope();

  // Derived from the matrix procedure (status read keyed by system), so a
  // team-scoped user with a grant on some systems sees their stat; a
  // global-only rule check hid it from every team user.
  const accessApi = useApi(accessApiRef);
  const { allowed: canReadStatus } = accessApi.useProcedureAccess(
    HealthCheckApi.contract.getBulkSystemHealthMatrix,
  );

  const systemsQuery = catalogClient.listSystems.useQuery(
    {},
    { enabled: canReadStatus },
  );
  const systemIds = useMemo(
    () => (systemsQuery.data?.systems ?? []).map((system) => system.id),
    [systemsQuery.data],
  );
  // The gated query derives the same verdict from the contract itself.
  const matrixQuery = healthCheckClient.getBulkSystemHealthMatrix.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );

  if (!canReadStatus) return <></>;
  if (!systemsQuery.data) return <></>;
  if (systemIds.length > 0 && !matrixQuery.data) return <></>;

  const failing = countFailingChecks({
    rollups: rollupByCheck({
      matrix: matrixQuery.data?.statuses ?? {},
      environmentId: scope.environmentId,
    }),
  });
  return (
    <span className={failing > 0 ? "text-status-down-text" : undefined}>
      {failing === 0
        ? "No checks failing"
        : `${failing} ${failing === 1 ? "check" : "checks"} failing`}
    </span>
  );
};
