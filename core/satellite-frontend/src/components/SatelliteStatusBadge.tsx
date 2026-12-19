import React from "react";
import { StatusBadge } from "@checkstack/ui";
import {
  satelliteStatusToKind,
  type SatelliteStatus,
} from "@checkstack/satellite-common";

const LABELS: Record<SatelliteStatus, string> = {
  online: "Online",
  offline: "Offline",
};

/**
 * A satellite's connection state as a Porcelain glyph + word, through the
 * common `satelliteStatusToKind` mapper (online up, offline down).
 */
export const SatelliteStatusBadge: React.FC<{
  status: SatelliteStatus;
}> = ({ status }) => (
  <StatusBadge
    size="sm"
    status={satelliteStatusToKind({ status })}
    label={LABELS[status]}
  />
);
