import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabIds, defineSystemTab } from "@checkstack/catalog-common";
import {
  DashboardsApi,
  dashboardsAccess,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";

const ext = extensionScope(pluginMetadata);

/** Every system hub contribution of the dashboards plugin. */
export const dashboardsSystemHubExtensions = [
  // Badge: same query (and key) the tab body issues.
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.dashboards",
    id: SystemTabIds.dashboards,
    label: "Dashboards",
    order: 80,
    configurable: true,
    source: {
      api: DashboardsApi,
      procedure: "listDashboardsForSystem",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data }) => ({ count: data?.dashboards.length ?? 0 }),
    },
    load: () =>
      import("./components/SystemDashboardsCard").then((m) => ({
        default: m.SystemDashboardsCard,
      })),
    globalLink: () => ({
      href: resolveRoute(dashboardsRoutes.routes.list),
      label: "All dashboards",
      accessRule: dashboardsAccess.dashboard.read,
    }),
  }),
];
