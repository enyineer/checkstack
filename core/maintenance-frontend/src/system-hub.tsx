import { useAllMaintenances } from "./use-all-maintenances";
import {
  accessApiRef,
  extensionScope,
  useApi,
} from "@checkstack/frontend-api";
import {
  SystemActionsSlot,
  SystemTabIds,
  defineSystemTabSection,
  type System,
  type SystemActionState,
  type SystemSituation,
} from "@checkstack/catalog-common";
import { pluginMetadata } from "@checkstack/maintenance-common";
import { MaintenanceApi } from "./api";
import {
  maintenanceSectionState,
  pickActiveMaintenance,
  scheduleMaintenancePath,
  systemMaintenancesQueryInput,
} from "./system-hub.logic";

const ext = extensionScope({ plugin: pluginMetadata });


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
    href: scheduleMaintenancePath({ systemId: system.id }),
  };
}

/** Every system hub contribution of the maintenance plugin. */
export const maintenanceSystemHubExtensions = [
  // Section badge: the same query (and key) the section body issues.
  defineSystemTabSection({
    scope: ext,
    extensionId: "system-tab-section.maintenance",
    tabId: SystemTabIds.incidents,
    order: 20,
    title: "Maintenance",
    source: {
      access: MaintenanceApi.contract.listMaintenances,
      useData: ({ systemId }) =>
        useAllMaintenances({
          filters: systemMaintenancesQueryInput({ systemId }),
        }),
      state: ({ data, loading }) =>
        maintenanceSectionState({ maintenances: data?.items, loading }),
    },
    load: () =>
      import("./components/SystemMaintenanceSection").then((m) => ({
        default: m.SystemMaintenanceSection,
      })),
  }),
  ext.metadata(SystemActionsSlot, {
    id: "system-action.open-maintenance",
    metadata: {
      placement: "primary",
      precedence: 90,
      group: "respond",
      useAction: useOpenMaintenanceAction,
    },
  }),
  ext.metadata(SystemActionsSlot, {
    id: "system-action.schedule",
    metadata: {
      placement: "menu",
      order: 20,
      group: "respond",
      useAction: useScheduleMaintenanceAction,
    },
  }),
];
