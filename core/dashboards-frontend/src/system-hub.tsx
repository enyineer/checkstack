import { extensionScope, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemTabIds,
  SystemTabsSlot,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  DashboardsApi,
  dashboardsAccess,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";

const ext = extensionScope(pluginMetadata);


/** Dashboards tab badge: same query (and key) the tab body issues. */
function useDashboardsTabState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(DashboardsApi);
  const { data, isLoading } = client.listDashboardsForSystem.useQuery(
    { systemId },
    { enabled: systemId !== "" },
  );
  const count = data?.dashboards.length ?? 0;
  return { visible: count > 0, count, loading: isLoading };
}

/** Every system hub contribution of the dashboards plugin. */
export const dashboardsSystemHubExtensions = [
  ext.slot(SystemTabsSlot, {
    id: "system-tab.dashboards",
    load: () =>
      import("./components/SystemDashboardsCard").then((m) => ({
        default: m.SystemDashboardsCard,
      })),
    metadata: {
      id: SystemTabIds.dashboards,
      label: "Dashboards",
      order: 80,
      readAccess: dashboardsAccess.dashboard.read,
      configurable: true,
      useTabState: useDashboardsTabState,
      globalLink: () => ({
        href: resolveRoute(dashboardsRoutes.routes.list),
        label: "All dashboards",
        accessRule: dashboardsAccess.dashboard.read,
      }),
    },
  }),
];
