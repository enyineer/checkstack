import React from "react";
import {
  usePluginClient,
  type IaBadgeContext,
} from "@checkstack/frontend-api";
import { IncidentApi } from "../api";
import { openIncidentBadgeLabel } from "../pages/incidentsIndex.logic";

/**
 * Sidebar badge on the Incidents entry: how many incidents are open. Uses the
 * exact input the Incidents index sends by default, so both share one cached
 * query. Renders nothing when no incident is open, while loading, or when the
 * caller cannot read incidents.
 */
export const IncidentsNavBadge: React.FC<IaBadgeContext> = ({ mode }) => {
  const client = usePluginClient(IncidentApi);
  const { data } = client.listIncidents.useQuery({ includeResolved: false });
  const open = data?.incidents.length ?? 0;
  if (open === 0) return <></>;
  const label = openIncidentBadgeLabel({ count: open });
  if (mode === "rail") {
    return (
      <span
        role="img"
        aria-label={label}
        className="block size-2 rounded-sm bg-status-down"
      />
    );
  }
  return (
    <span
      aria-label={label}
      className="numeric rounded-sm border border-border bg-card px-1.5 text-xs text-status-down-text"
    >
      {open}
    </span>
  );
};
