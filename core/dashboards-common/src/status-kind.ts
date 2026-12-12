import type { StatusKind } from "@checkstack/common";
import type { DashboardStatus } from "./data-frames";

const DASHBOARD_STATUS_KIND: Record<DashboardStatus, StatusKind> = {
  healthy: "up",
  degraded: "degraded",
  unhealthy: "down",
  unknown: "nodata",
  maintenance: "maintenance",
};

/** Map a dashboard `status` column value onto the shared Porcelain status model. */
export function dashboardStatusToKind({
  status,
}: {
  status: DashboardStatus;
}): StatusKind {
  return DASHBOARD_STATUS_KIND[status];
}
