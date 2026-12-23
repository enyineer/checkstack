import { extensionScope } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SystemTabIds, defineSystemTab } from "@checkstack/catalog-common";
import {
  DashboardsApi,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { AuthApi } from "@checkstack/auth-common";
import { dashboardsIndexGate } from "./gates";

const ext = extensionScope({ plugin: pluginMetadata });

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
    // The create dialog's owning-team picker.
    optionalReads: [
      AuthApi.contract.getMyManagingTeams,
      AuthApi.contract.getMyTeams,
    ],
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
      gate: dashboardsIndexGate,
    }),
  }),
];
