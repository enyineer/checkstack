import React, { useMemo } from "react";
import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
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

  const systemsQuery = catalogClient.listSystems.useGatedQuery({});
  const systems = systemsQuery.state === "ready" ? systemsQuery.data.systems : undefined;
  const systemIds = useMemo(
    () => (systems ?? []).map((system) => system.id),
    [systems],
  );
  // The matrix read is gated on the contract: a team-scoped user with a grant
  // on some systems sees their stat, a caller without status read nothing.
  const matrixQuery = healthCheckClient.getBulkSystemHealthMatrix.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0 },
  );

  // Nothing until both reads are READY: a failed or denied read never turns
  // into "No checks failing".
  if (systemsQuery.state !== "ready") return <></>;
  if (systemIds.length > 0 && matrixQuery.state !== "ready") return <></>;
  if (systemIds.length === 0 && matrixQuery.state === "denied") return <></>;

  const failing = countFailingChecks({
    rollups: rollupByCheck({
      matrix: matrixQuery.state === "ready" ? matrixQuery.data.statuses : {},
      environmentId: scope.environmentId,
    }),
  });
  const scopeOfRead =
    systemsQuery.scope === "visible" ||
    (matrixQuery.state === "ready" && matrixQuery.scope === "visible")
      ? "visible"
      : "all";
  return (
    <span className={failing > 0 ? "text-status-down-text" : undefined}>
      {failing === 0
        ? scopeOfRead === "visible"
          ? "None of the checks you can see failing"
          : "No checks failing"
        : `${failing} ${failing === 1 ? "check" : "checks"} failing`}
    </span>
  );
};
