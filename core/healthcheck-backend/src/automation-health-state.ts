import type { Logger } from "@checkstack/backend-api";
import type { InferClient } from "@checkstack/common";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import type { AutomationHealthStateProvider } from "@checkstack/automation-backend-api";
import type { HealthCheckService } from "./service";

/**
 * The health half of the automation sensing layer. automation-backend OWNS the
 * {@link AutomationHealthStateProvider} contract; this plugin supplies it so
 * the automation platform never imports a health-check package. It reads the
 * same service the `getHealthState` / `getBulkHealthState` RPCs use.
 */
export function createAutomationHealthStateProvider({
  service,
  maintenanceClient,
  logger,
}: {
  service: HealthCheckService;
  maintenanceClient: InferClient<typeof MaintenanceApi>;
  logger: Logger;
}): AutomationHealthStateProvider {
  return {
    getHealthState: ({ systemId, configurationId, transitionWindowMinutes }) =>
      service.getHealthState({
        systemId,
        configurationId,
        transitionWindowMinutes,
        maintenanceClient,
        logger,
      }),
    getBulkHealthState: async ({ systemIds, transitionWindowMinutes }) => ({
      states: await service.getBulkHealthState({
        systemIds,
        transitionWindowMinutes,
        maintenanceClient,
        logger,
      }),
    }),
  };
}
