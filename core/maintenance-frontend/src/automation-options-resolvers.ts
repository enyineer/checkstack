import { collectAllPages } from "@checkstack/common";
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
      const maintenanceClient = rpcApi.forPlugin(MaintenanceApi);
      const { items: maintenances } = await collectAllPages({
        fetchPage: ({ limit, offset }) =>
          maintenanceClient.listMaintenances({ limit, offset }),
      });
      return maintenances.map((maintenance) => ({
        value: maintenance.id,
        label: maintenance.title,
        description: maintenance.status,
      }));
    },
  };
}
