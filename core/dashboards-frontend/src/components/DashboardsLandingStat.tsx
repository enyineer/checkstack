import { usePluginClient } from "@checkstack/frontend-api";
import { DashboardsApi } from "@checkstack/dashboards-common";
import { formatNumber } from "@checkstack/ui";

/**
 * "12 dashboards" on the Explore landing card (`IaLandingStatSlot`). Counts the
 * dashboards the caller can open; renders nothing while loading or on error.
 */
export function DashboardsLandingStat() {
  const client = usePluginClient(DashboardsApi);
  const read = client.listDashboards.useGatedQuery();
  // Not ready (loading, denied, failed): no count, never "0 dashboards".
  if (read.state !== "ready") return null;
  const count = read.data.dashboards.length;
  return (
    <span>
      {formatNumber(count)} {count === 1 ? "dashboard" : "dashboards"}
    </span>
  );
}
