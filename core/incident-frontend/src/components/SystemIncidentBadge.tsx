import React from "react";
import {
  readyData,
  usePluginClient,
  type SlotContext,
} from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  systemBadgeOrderClass,
} from "@checkstack/catalog-common";
import { IncidentApi } from "../api";
import { type IncidentWithSystems } from "@checkstack/incident-common";
import { StatusBadge } from "@checkstack/ui";
import { useSystemIncidentBadgeDataOptional } from "./SystemIncidentBadgeData";

type Props = SlotContext<typeof SystemStateBadgesSlot>;

const SEVERITY_WEIGHTS = { critical: 3, major: 2, minor: 1 } as const;

/**
 * Finds the most severe incident from a list.
 */
function getMostSevereIncident(
  incidents: IncidentWithSystems[]
): IncidentWithSystems | undefined {
  if (incidents.length === 0) return undefined;
  const sorted = [...incidents].toSorted((a, b) => {
    return (
      (SEVERITY_WEIGHTS[b.severity as keyof typeof SEVERITY_WEIGHTS] || 0) -
      (SEVERITY_WEIGHTS[a.severity as keyof typeof SEVERITY_WEIGHTS] || 0)
    );
  });
  return sorted[0];
}

/**
 * Displays an incident badge for a system when it has an active incident.
 * Shows nothing if no active incidents.
 *
 * When rendered within SystemIncidentBadgeDataProvider, uses bulk-fetched data.
 * Otherwise, falls back to individual fetch.
 *
 * Listens for realtime updates via signals.
 */
export const SystemIncidentBadge: React.FC<Props> = ({ system }) => {
  const incidentClient = usePluginClient(IncidentApi);
  const badgeData = useSystemIncidentBadgeDataOptional();

  // Try to get data from provider first
  const providerIncidents = badgeData?.getIncidents(system?.id ?? "");
  const providerIncident = providerIncidents
    ? getMostSevereIncident(providerIncidents)
    : undefined;

  // Query for incidents if not using provider
  const read = incidentClient.getIncidentsForSystem.useGatedQuery(
    { systemId: system?.id ?? "" },
    { enabled: !badgeData && !!system?.id }
  );
  // A badge only signals a present incident; no badge for a failed read.
  const incidents = readyData(read);

  const localIncident = incidents
    ? getMostSevereIncident(incidents)
    : undefined;

  // Use provider data if available, otherwise use local state
  const activeIncident = badgeData ? providerIncident : localIncident;

  if (!activeIncident) return;

  // Critical reads as down, major as degraded; a minor incident is the lowest
  // impact and carries no status colour (neutral word only).
  if (activeIncident.severity === "critical") {
    return (
      <StatusBadge
        status="down"
        size="sm"
        label="Critical incident"
        className={systemBadgeOrderClass({ status: "down" })}
      />
    );
  }

  if (activeIncident.severity === "major") {
    return (
      <StatusBadge
        status="degraded"
        size="sm"
        label="Major incident"
        className={systemBadgeOrderClass({ status: "degraded" })}
      />
    );
  }

  return (
    <StatusBadge
      status="neutral"
      size="sm"
      label="Informational incident"
      className={systemBadgeOrderClass({ status: "neutral" })}
    />
  );
};
