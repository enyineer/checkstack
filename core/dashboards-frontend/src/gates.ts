import type { Gate } from "@checkstack/common";
import { dashboardsContract } from "@checkstack/dashboards-common";

/**
 * Gate of the dashboards list (and the ad-hoc query page), shared by the
 * routes and every link INTO them (the system hub's "All dashboards").
 * Read-gated; creating is gated per system in the page.
 */
export const dashboardsIndexGate: Gate = {
  any: [
    { procedure: dashboardsContract.listDashboards },
    { procedure: dashboardsContract.createDashboard },
  ],
};
