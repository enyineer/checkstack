import { accessApiRef, extensionScope, useApi } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemTabIds,
  defineSystemTab,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import {
  DashboardsApi,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { AuthApi } from "@checkstack/auth-common";
import { dashboardsIndexGate } from "./gates";
import { addDashboardHref } from "./system-hub.logic";

const ext = extensionScope({ plugin: pluginMetadata });

/** Header menu and the tab's empty state: "New dashboard" for who may create one. */
function useAddDashboardAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(
    DashboardsApi.contract.createDashboard,
  );
  return {
    visible: allowed,
    label: "New dashboard",
    href: addDashboardHref({ systemId: system.id }),
  };
}

const addDashboardAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-dashboard",
  metadata: {
    placement: "menu",
    order: 30,
    group: "monitor",
    useAction: useAddDashboardAction,
  },
});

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
    emptyState: {
      title: "No dashboards yet",
      things: "dashboards",
      description:
        "A dashboard shows this system's health, metrics, logs and traces as charts on one page.",
      action: addDashboardAction,
    },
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
  addDashboardAction,
];
