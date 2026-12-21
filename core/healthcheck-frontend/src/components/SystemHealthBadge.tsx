import React from "react";
import { readyData, usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  systemBadgeOrderClass,
} from "@checkstack/catalog-common";
import { HealthCheckApi } from "../api";
import { StatusBadge } from "@checkstack/ui";
import { useSystemHealthBadgeDataOptional } from "./SystemHealthBadgeData";
import { Link } from "react-router";
import { resolveRoute } from "@checkstack/common";
import { healthcheckRoutes } from "@checkstack/healthcheck-common";
import { resolveHealthBadge, showNoChecksHint } from "./systemHealthBadge.logic";
import { useCatalogSystemHealthCheckDataOptional } from "./CatalogSystemHealthCheckDataProvider";

type Props = SlotContext<typeof SystemStateBadgesSlot>;

/**
 * Displays a health badge for a system based on its health check results.
 * Uses the backend's getSystemHealthStatus endpoint which evaluates
 * health status based on configured state thresholds.
 *
 * On the Systems list the row's resolved status (`resolvedStatus`, the one
 * system status) decides the badge, so it never contradicts the Status column.
 * Elsewhere the badge reports the checks only.
 *
 * When rendered within SystemHealthBadgeDataProvider, uses bulk-fetched data.
 * Otherwise, falls back to individual fetch.
 *
 * Realtime updates arrive via the SignalAutoInvalidator (auto-invalidates
 * `[["healthcheck"]]` queries when SYSTEM_STATUS_CHANGED fires).
 */
export const SystemHealthBadge: React.FC<Props> = ({
  system,
  resolvedStatus,
  statusShown,
}) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const badgeData = useSystemHealthBadgeDataOptional();

  const providerHealth = badgeData?.getHealth(system?.id ?? "");

  // `readyData`: the badge flags problem states only; no badge while unknown.
  const healthData = readyData(
    healthCheckClient.getSystemHealthStatus.useGatedQuery(
      { systemId: system?.id ?? "" },
      {
        enabled: !badgeData && !!system?.id,
        staleTime: 30_000,
      },
    ),
  );

  const health = providerHealth ?? healthData;
  // On the catalog lists (inside the bulk health-check data boundary) a
  // system without a check says so, with the way to add one.
  const checkData = useCatalogSystemHealthCheckDataOptional();

  // The badge flags PROBLEM states only (`degraded` / `unhealthy`). `healthy`
  // and `unknown` (unmeasured: no checks, or none have run yet) produce no
  // badge - see `resolveHealthBadge`. This is what stops a check-less system
  // from falsely reading "Degraded".
  const badge = resolveHealthBadge({
    status: health?.status,
    overrideReason: health?.override?.reason,
    resolvedStatus,
  });
  if (
    !badge &&
    system &&
    checkData &&
    showNoChecksHint({ countsLoaded: checkData.countsLoaded, count: checkData.getCount(system.id) })
  ) {
    const canAdd = checkData.canManageCapability && checkData.canManageSystem(system.id);
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground">
        No health checks
        {canAdd && (
          <Link
            className="font-medium text-foreground underline underline-offset-2 hover:no-underline"
            to={`${resolveRoute(healthcheckRoutes.routes.create, {})}?systemId=${encodeURIComponent(system.id)}`}
            onClick={(event) => event.stopPropagation()}
            aria-label={`Add a health check to ${system.name}`}
          >
            Add check
          </Link>
        )}
      </span>
    );
  }
  // The Status column already says it: do not repeat it among the signals.
  if (!badge || statusShown) return <></>;

  return (
    <StatusBadge
      status={badge.status}
      size="sm"
      label={badge.label}
      className={systemBadgeOrderClass({ status: badge.status })}
    />
  );
};
