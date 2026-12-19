import React from "react";
import type { StatusKind } from "@checkstack/common";
import { KpiValue, StatusBadge } from "@checkstack/ui";
import type { SatelliteWithStatus } from "@checkstack/satellite-common";
import { computeFleetSummary } from "./fleetSummary.logic";

interface StatTileProps {
  value: number;
  caption: string;
  /** The status this tile encodes, if any (glyph + word, never hue alone). */
  status?: StatusKind;
}

const StatTile: React.FC<StatTileProps> = ({ value, caption, status }) => (
  <div className="rounded-lg border border-border bg-card p-[var(--d-pad)]">
    <KpiValue value={value} size="card" />
    <div className="mt-1">
      {status ? (
        <StatusBadge size="sm" status={status} label={caption} />
      ) : (
        <span className="text-xs text-muted-foreground">{caption}</span>
      )}
    </div>
  </div>
);

/**
 * The page's number-led read of fleet health, derived client-side from the
 * loaded list. Online and offline carry a status glyph + word; offline only
 * reads as down while at least one satellite is actually offline.
 */
export const FleetSummaryStrip: React.FC<{
  satellites: ReadonlyArray<Pick<SatelliteWithStatus, "status">>;
}> = ({ satellites }) => {
  const { total, online, offline } = computeFleetSummary(satellites);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <StatTile value={total} caption="satellites" />
      <StatTile value={online} caption="online" status="up" />
      <StatTile
        value={offline}
        caption="offline"
        status={offline > 0 ? "down" : undefined}
      />
    </div>
  );
};
