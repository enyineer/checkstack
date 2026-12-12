import React, { useEffect } from "react";
import { Link } from "react-router";
import { usePluginClient, type SlotContext } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  FROM_SYSTEM_PARAM,
  SystemOverviewCardsSlot,
} from "@checkstack/catalog-common";
import { incidentRoutes } from "@checkstack/incident-common";
import { IncidentApi } from "../api";
import { QueryErrorState } from "@checkstack/ui";
import { getIncidentSeverityBadge, getIncidentStatusBadge } from "../utils/badges";

type Props = SlotContext<typeof SystemOverviewCardsSlot>;

/**
 * Overview card of the system hub: the system's OPEN incidents, compact.
 * Renders nothing when there are none (the banner already says "all good").
 */
export const SystemOpenIncidentsCard: React.FC<Props> = ({
  system,
  tabHref,
  onLoadingChange,
}) => {
  const client = usePluginClient(IncidentApi);
  const read = client.getIncidentsForSystem.useGatedQuery({ systemId: system.id });
  const isLoading = read.state === "loading";

  useEffect(() => {
    onLoadingChange("incident.open-incidents", isLoading);
  }, [isLoading, onLoadingChange]);

  if (read.state === "error") {
    return (
      <section
        className="rounded-lg border border-border bg-card"
        data-testid="system-open-incidents-card"
      >
        <header className="border-b border-border px-4 py-2.5">
          <h3 className="text-sm font-semibold text-foreground">Open incidents</h3>
        </header>
        <QueryErrorState
          error={read.error}
          resource="incidents"
          onRetry={() => void read.refetch()}
        />
      </section>
    );
  }
  // Nothing while loading, for a caller who may not read incidents, or when
  // no incident is open (the banner already says "all good").
  if (read.state !== "ready" || read.data.length === 0) return null;
  const incidents = read.data;

  return (
    <section
      className="rounded-lg border border-border bg-card"
      data-testid="system-open-incidents-card"
    >
      <header className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <h3 className="text-sm font-semibold text-foreground">
          Open incidents
        </h3>
        <Link to={tabHref} className="text-xs text-muted-foreground hover:text-foreground">
          View all
        </Link>
      </header>
      <ul className="divide-y divide-border">
        {incidents.slice(0, 3).map((incident) => (
          <li key={incident.id}>
            <Link
              to={`${resolveRoute(incidentRoutes.routes.detail, {
                incidentId: incident.id,
              })}?${FROM_SYSTEM_PARAM}=${encodeURIComponent(system.id)}`}
              className="flex items-center gap-2 px-4 py-2 no-underline hover:bg-muted"
            >
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                {incident.title}
              </span>
              {getIncidentSeverityBadge(incident.severity)}
              {getIncidentStatusBadge(incident.status)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
