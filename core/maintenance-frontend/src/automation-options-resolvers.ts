import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import {
  MaintenanceApi,
  MAINTENANCE_OPTIONS_RESOLVER,
} from "@checkstack/maintenance-common";

/** Automation-editor picker over the current maintenances the user can read. */
export function buildMaintenanceAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [MAINTENANCE_OPTIONS_RESOLVER]: async () => {
      const { maintenances } = await rpcApi
        .forPlugin(MaintenanceApi)
        .listMaintenances({});
      return maintenances.map((maintenance) => ({
        value: maintenance.id,
        label: maintenance.title,
        description: maintenance.status,
      }));
    },
  };
}
