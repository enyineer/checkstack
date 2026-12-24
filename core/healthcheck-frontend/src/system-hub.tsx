import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import { systemFilterHref } from "@checkstack/common";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { MaintenanceApi } from "@checkstack/maintenance-common";
import { SatelliteApi } from "@checkstack/satellite-common";
import {
  CatalogApi,
  SystemActionsSlot,
  SystemOverviewCardsSlot,
  SystemTabIds,
  defineSystemTab,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import {
  HealthCheckApi,
  healthCheckContract,
  healthcheckRoutes,
  pluginMetadata,
} from "@checkstack/healthcheck-common";
import { healthChecksIndexGate } from "./gates";
import { addHealthCheckHref, checksTabState } from "./system-hub.logic";

const ext = extensionScope({ plugin: pluginMetadata });


/** Header menu: "New health check" for who may author one. */
function useAddHealthCheckAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  // Either write the editor saves through: a plain create, or create-and-assign
  // to THIS system (parent-gated on managing it, so its owning team may).
  const { allowed: mayCreate } = accessApi.useProcedureAccess(
    HealthCheckApi.contract.createConfiguration,
  );
  const { allowed: mayCreateForSystem } = accessApi.useProcedureAccess(
    HealthCheckApi.contract.createAndAssign,
    { systemId: system.id },
  );
  return {
    visible: mayCreate || mayCreateForSystem,
    label: "New health check",
    href: addHealthCheckHref({ systemId: system.id }),
  };
}

const addCheckAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-check",
  metadata: {
    placement: "menu",
    order: 10,
    group: "monitor",
    useAction: useAddHealthCheckAction,
  },
});

/** Every system hub contribution of the health check plugin. */
export const healthCheckSystemHubExtensions = [
  defineSystemTab({
    scope: ext,
    extensionId: "system-tab.checks",
    id: SystemTabIds.checks,
    label: "Checks",
    order: 10,
    configurable: true,
    emptyState: {
      title: "No health checks yet",
      things: "health checks",
      description:
        "Health checks probe this system on a schedule and report whether it is up. Add the first one to start monitoring it.",
      action: addCheckAction,
    },
    // Badge: the same query (and key) the tab body issues.
    source: {
      api: HealthCheckApi,
      procedure: "getSystemHealthOverview",
      input: ({ systemId }) => ({ systemId }),
      state: ({ data, loading }) =>
        checksTabState({ checks: data?.checks, loading }),
    },
    // The body needs the system's environments (live vs. old slices); the
    // drawer's charts, runs and run detail are additions to the overview.
    reads: [CatalogApi.contract.listSystemEnvironments],
    optionalReads: [
      CatalogApi.contract.listEnvironments,
      HealthCheckApi.contract.getStrategies,
      HealthCheckApi.contract.getCollectors,
      HealthCheckApi.contract.getConfiguration,
      HealthCheckApi.contract.getHistory,
      HealthCheckApi.contract.getDetailedHistory,
      HealthCheckApi.contract.getDetailedAggregatedHistory,
      HealthCheckApi.contract.getRunById,
      HealthCheckApi.contract.getRunCaptures,
      AnomalyApi.contract.getAnomalyBaselines,
      SatelliteApi.contract.listSatellites,
    ],
    // Heavy (drawer pulls the chart kit + history table): lazy.
    load: () =>
      import("./components/HealthCheckSystemOverview").then((m) => ({
        default: m.HealthCheckSystemOverview,
      })),
    globalLink: ({ systemId }) => ({
      href: systemFilterHref({ route: healthcheckRoutes.routes.config, systemId }),
      label: "All health checks",
      gate: healthChecksIndexGate,
    }),
  }),
  ext.slot(SystemOverviewCardsSlot, {
    id: "system-overview.checks",
    reads: [
      healthCheckContract.getSystemHealthOverview,
      healthCheckContract.getSystemCheckHeartbeats,
    ],
    // Maintenance windows only hatch the ticks they cover.
    optionalReads: [MaintenanceApi.contract.getMaintenanceWindowsForRange],
    load: () =>
      import("./components/SystemChecksOverviewCard").then((m) => ({
        default: m.SystemChecksOverviewCard,
      })),
    metadata: {
      tabId: SystemTabIds.checks,
      order: 10,
      width: "full",
      gate: { procedure: healthCheckContract.getSystemHealthOverview },
    },
  }),
  addCheckAction,
];
