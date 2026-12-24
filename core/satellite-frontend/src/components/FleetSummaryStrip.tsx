import React from "react";
import { StatTile } from "@checkstack/ui";
import type { SatelliteWithStatus } from "@checkstack/satellite-common";
import { computeFleetSummary } from "./fleetSummary.logic";

/**
 * The page's number-led read of fleet health, derived client-side from the
 * loaded list. Offline only reads as down while at least one satellite is
 * actually offline.
 */
export const FleetSummaryStrip: React.FC<{
  satellites: ReadonlyArray<Pick<SatelliteWithStatus, "status">>;
}> = ({ satellites }) => {
  const { total, online, offline } = computeFleetSummary(satellites);

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-3">
      <StatTile label="Satellites" value={total} />
      <StatTile label="Online" value={online} tone="success" />
      <StatTile
        label="Offline"
        value={offline}
        tone={offline > 0 ? "danger" : "neutral"}
      />
    </div>
  );
};
