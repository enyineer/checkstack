import React from "react";
import {
  usePluginClient,
  type IaBadgeContext,
} from "@checkstack/frontend-api";
import { NavBadge } from "@checkstack/ui";
import { IncidentApi } from "../api";
import { openIncidentBadgeLabel } from "../pages/incidentsIndex.logic";

/**
 * Sidebar badge on the Incidents entry: how many incidents are open (the
 * list's `total`). Renders nothing when no incident is open, while loading, or when the
 * caller cannot read incidents.
 */
export const IncidentsNavBadge: React.FC<IaBadgeContext> = ({ mode }) => {
  const client = usePluginClient(IncidentApi);
  // One row is enough: the badge only reads the server's open count.
  const read = client.listIncidents.useGatedQuery({
    includeResolved: false,
    limit: 1,
  });
  // A count badge: absent unless the read is ready (a failed read shows no
  // count, never "0 open").
  const open = read.state === "ready" ? read.data.total : 0;
  if (open === 0) return <></>;
  const label = openIncidentBadgeLabel({ count: open });
  // The shared sidebar badge: an open incident is a "down" signal.
  return <NavBadge count={open} status="down" label={label} mode={mode} />;
};
