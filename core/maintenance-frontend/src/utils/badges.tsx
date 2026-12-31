import React from "react";
import type { StatusOrNeutral } from "@checkstack/common";
import { StatusBadge, type PageHeaderStatus } from "@checkstack/ui";
import { maintenanceStatusToKind, type MaintenanceStatus } from "@checkstack/maintenance-common";

/**
 * Impact rank for maintenance status: active windows sort first, then upcoming,
 * then finished. Derived from the raw enum so ascending table sort surfaces the
 * live/soon windows before completed or cancelled ones.
 */
export const maintenanceStatusRank: Record<MaintenanceStatus, number> = {
  in_progress: 0,
  scheduled: 1,
  completed: 2,
  cancelled: 3,
};

const STATUS_LABELS: Record<MaintenanceStatus, string> = {
  scheduled: "Scheduled",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Canceled",
};

/**
 * The mark and the word of a maintenance status. The mark comes from
 * `maintenanceStatusToKind`, so the list, the page and Home show the same one.
 */
export function presentMaintenanceStatus(status: MaintenanceStatus): {
  status: StatusOrNeutral;
  label: string;
} {
  return { status: maintenanceStatusToKind({ status }), label: STATUS_LABELS[status] };
}

/**
 * Returns a styled status pill for the given maintenance status.
 * Use this utility to ensure consistent status badge styling across the plugin.
 */
export function getMaintenanceStatusBadge(
  status: MaintenanceStatus
): React.ReactNode {
  const { status: pillStatus, label } = presentMaintenanceStatus(status);
  return <StatusBadge status={pillStatus} size="sm" label={label} />;
}

/** The status of a maintenance for its page header. */
export function maintenancePageStatus(status: MaintenanceStatus): PageHeaderStatus {
  const { status: kind, label } = presentMaintenanceStatus(status);
  return { kind, label };
}

/**
 * Maps a maintenance status to its colorblind-safe status kind. Surfaced so
 * list rows and cards can tint their status dot in the same hue the
 * pill already uses - status presentation logic stays in one place.
 */
export function getMaintenanceStatusKind(
  status: MaintenanceStatus,
): StatusOrNeutral {
  return presentMaintenanceStatus(status).status;
}
