import {
  extractErrorMessage,
  type InferClient,
  type Logger,
} from "@checkstack/common";
import type { MaintenanceApi } from "@checkstack/maintenance-common";
import type { MaintenanceService } from "./service";

/**
 * One run of the status-transition job: start and complete the windows whose
 * time has come. Each goes through the `addUpdate` procedure, which handles the
 * hooks, signals and notifications.
 */
export async function runStatusTransitions({
  service,
  client,
  logger,
}: {
  service: Pick<
    MaintenanceService,
    "getMaintenancesToStart" | "getMaintenancesToComplete"
  >;
  client: Pick<InferClient<typeof MaintenanceApi>, "addUpdate">;
  logger: Logger;
}): Promise<void> {
  const steps = [
    {
      statusChange: "in_progress",
      message: "Maintenance started automatically",
      due: () => service.getMaintenancesToStart(),
    },
    {
      statusChange: "completed",
      message: "Maintenance completed automatically",
      due: () => service.getMaintenancesToComplete(),
    },
  ] as const;

  for (const { statusChange, message, due } of steps) {
    for (const maintenance of await due()) {
      try {
        await client.addUpdate({
          maintenanceId: maintenance.id,
          message,
          statusChange,
          // When it was due, not the (late) job's time: after a long downtime
          // nobody is told about it anymore.
          occurredAt: maintenance.transitionAt,
        });
        logger.info(
          `Maintenance "${maintenance.title}" transitioned to ${statusChange}`,
        );
      } catch (error) {
        logger.error(
          `Failed to transition maintenance ${maintenance.id}: ${extractErrorMessage(error)}`,
        );
      }
    }
  }
}
