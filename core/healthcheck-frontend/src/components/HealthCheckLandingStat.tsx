import React, { useMemo } from "react";
import { useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
} from "@checkstack/healthcheck-common";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  countDegradedChecks,
  failingSummaryText,
  landingStatLine,
  rollupByCheck,
  summarizeFailing,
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

  // Paused checks are left out of the count (as the index leaves them out).
  const configurationsQuery = healthCheckClient.getConfigurations.useGatedQuery({});
  const configurations =
    configurationsQuery.state === "ready" ? configurationsQuery.data.configurations : undefined;
  const pausedIds = useMemo(
    () => new Set((configurations ?? []).filter((c) => c.paused).map((c) => c.id)),
    [configurations],
  );

  // Nothing until both reads are READY: a failed or denied read never turns
  // into "No checks failing".
  if (systemsQuery.state !== "ready") return <></>;
  if (systemIds.length > 0 && matrixQuery.state !== "ready") return <></>;
  if (systemIds.length === 0 && matrixQuery.state === "denied") return <></>;
  // A caller without the config read still sees the count (paused unknown); a
  // pending or failed read shows nothing rather than a number that may be wrong.
  if (
    configurationsQuery.state === "loading" ||
    configurationsQuery.state === "error"
  ) {
    return <></>;
  }

  const summaryText = failingSummaryText({
    summary: summarizeFailing({
      matrix: matrixQuery.state === "ready" ? matrixQuery.data.statuses : {},
      environmentId: scope.environmentId,
      pausedIds,
    }),
  });
  const scopeOfRead =
    systemsQuery.scope === "visible" ||
    (matrixQuery.state === "ready" && matrixQuery.scope === "visible")
      ? "visible"
      : "all";
  const degradedCount = countDegradedChecks({
    rollups: rollupByCheck({
      matrix: matrixQuery.state === "ready" ? matrixQuery.data.statuses : {},
      environmentId: scope.environmentId,
    }),
    pausedIds,
  });
  const line = landingStatLine({
    failingText: summaryText,
    degradedCount,
    checkCount: configurations?.length,
    scopeOfRead,
  });
  return (
    <span
      className={
        line.tone === "down"
          ? "text-status-down-text"
          : line.tone === "degraded"
            ? "text-status-degraded-text"
            : undefined
      }
    >
      {line.text}
    </span>
  );
};
