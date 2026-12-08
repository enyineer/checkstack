import {
  accessApiRef,
  createSlotExtension,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import {
  SystemActionsSlot,
  SystemOverviewCardsSlot,
  SystemTabIds,
  SystemTabsSlot,
  type System,
  type SystemActionState,
  type SystemSituation,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthCheckAccess,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { addHealthCheckHref, checksTabState } from "./system-hub.logic";

/** Checks tab badge: the same query (and key) the tab body issues. */
function useChecksTabState({ systemId }: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(HealthCheckApi);
  const { data, isLoading } = client.getSystemHealthOverview.useQuery({
    systemId,
  });
  return checksTabState({ checks: data?.checks, loading: isLoading });
}

/** Header menu: "Add health check" for who may author one. */
function useAddHealthCheckAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(
    HealthCheckApi.contract.createConfiguration,
  );
  return {
    visible: allowed,
    label: "Add health check",
    href: addHealthCheckHref({ systemId: system.id }),
  };
}

/** Every system hub contribution of the health check plugin. */
export const healthCheckSystemHubExtensions = [
  createSlotExtension(SystemTabsSlot, {
    id: "healthcheck.system-tab.checks",
    // Heavy (drawer pulls the chart kit + history table): lazy.
    load: () =>
      import("./components/HealthCheckSystemOverview").then((m) => ({
        default: m.HealthCheckSystemOverview,
      })),
    metadata: {
      id: SystemTabIds.checks,
      label: "Checks",
      order: 10,
      readAccess: healthCheckAccess.status,
      configurable: true,
      emptyState: {
        title: "No health checks yet",
        description:
          "Health checks probe this system on a schedule and report whether it is up. Add the first one to start monitoring it.",
        actionId: "healthcheck.system-action.add-check",
      },
      useTabState: useChecksTabState,
      globalLink: ({ systemId }) => ({
        href: `${resolveRoute(healthcheckRoutes.routes.config)}?system=${encodeURIComponent(systemId)}`,
        label: "All health checks",
        accessRule: healthCheckAccess.configuration.read,
      }),
    },
  }),
  createSlotExtension(SystemOverviewCardsSlot, {
    id: "healthcheck.system-overview.checks",
    load: () =>
      import("./components/SystemChecksOverviewCard").then((m) => ({
        default: m.SystemChecksOverviewCard,
      })),
    metadata: {
      tabId: SystemTabIds.checks,
      order: 10,
      width: "full",
      readAccess: healthCheckAccess.status,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "healthcheck.system-action.add-check",
    component: () => null,
    metadata: {
      placement: "menu",
      priority: 10,
      group: "monitor",
      useAction: useAddHealthCheckAction,
    },
  }),
];
