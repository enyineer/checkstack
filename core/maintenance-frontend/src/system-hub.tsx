import {
  accessApiRef,
  createSlotExtension,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  SystemActionsSlot,
  SystemTabIds,
  SystemTabSectionsSlot,
  type System,
  type SystemActionState,
  type SystemSituation,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { maintenanceAccess } from "@checkstack/maintenance-common";
import { MaintenanceApi } from "./api";
import {
  maintenanceSectionState,
  pickActiveMaintenance,
  scheduleMaintenanceHref,
  systemMaintenancesQueryInput,
} from "./system-hub.logic";

/** Section badge: the same query (and key) the section body issues. */
function useMaintenanceSectionState({
  systemId,
}: SystemTabStateInput): SystemTabState {
  const client = usePluginClient(MaintenanceApi);
  const { data, isLoading } = client.listMaintenances.useQuery(
    systemMaintenancesQueryInput({ systemId }),
  );
  return maintenanceSectionState({
    maintenances: data?.maintenances,
    loading: isLoading,
  });
}

/** Banner primary: "Open maintenance" while a window is in progress. */
function useOpenMaintenanceAction({
  situation,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const active = pickActiveMaintenance({ situation });
  return {
    visible: active !== undefined,
    label: "Open maintenance",
    href: active?.href,
  };
}

/** Header menu: "Schedule maintenance" for who may create one. */
function useScheduleMaintenanceAction({
  system,
}: {
  system: System;
  situation: SystemSituation | undefined;
}): SystemActionState {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useProcedureAccess(
    MaintenanceApi.contract.createMaintenance,
  );
  return {
    visible: allowed,
    label: "Schedule maintenance",
    href: scheduleMaintenanceHref({ systemId: system.id }),
  };
}

/** Every system hub contribution of the maintenance plugin. */
export const maintenanceSystemHubExtensions = [
  createSlotExtension(SystemTabSectionsSlot, {
    id: "maintenance.system-tab-section.maintenance",
    load: () =>
      import("./components/SystemMaintenanceSection").then((m) => ({
        default: m.SystemMaintenanceSection,
      })),
    metadata: {
      tabId: SystemTabIds.incidents,
      order: 20,
      title: "Maintenance",
      readAccess: maintenanceAccess.maintenance.read,
      useSectionState: useMaintenanceSectionState,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "maintenance.system-action.open-maintenance",
    component: () => null,
    metadata: {
      placement: "primary",
      priority: 90,
      group: "respond",
      useAction: useOpenMaintenanceAction,
    },
  }),
  createSlotExtension(SystemActionsSlot, {
    id: "maintenance.system-action.schedule",
    component: () => null,
    metadata: {
      placement: "menu",
      priority: 20,
      group: "respond",
      useAction: useScheduleMaintenanceAction,
    },
  }),
];
