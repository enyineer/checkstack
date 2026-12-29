import {
  extractErrorMessage,
  type Actor,
  type Logger,
} from "@checkstack/common";
import { pluginMetadata } from "@checkstack/maintenance-common";
import { postMaintenanceUpdate, type PostUpdateDeps } from "./post-update";
import type { MaintenanceService } from "./service";

/** Who starts and completes windows at their planned time. */
const JOB_ACTOR: Actor = {
  type: "service",
  id: pluginMetadata.pluginId,
  name: pluginMetadata.pluginId,
};

/**
 * One run of the status-transition job: start and complete the windows whose
 * time has come. Each goes the way of the `addUpdate` procedure, with its hooks,
 * signals and notifications. A window that changed after it was read is left
 * alone; the next run sees its new times.
 */
export async function runStatusTransitions({
  service,
  entityHandle,
  aftermath,
  logger,
}: Omit<PostUpdateDeps, "service"> & {
  service: PostUpdateDeps["service"] &
    Pick<
      MaintenanceService,
      | "getMaintenancesToStart"
      | "getMaintenancesToComplete"
      | "addAutomaticUpdate"
    >;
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
        const input = {
          maintenanceId: maintenance.id,
          message,
          statusChange,
          // When it was due, not the (late) job's time: after a long downtime
          // nobody is told about it anymore.
          occurredAt: maintenance.transitionAt,
        };
        const posted = await postMaintenanceUpdate({
          service,
          entityHandle,
          aftermath,
          actor: JOB_ACTOR,
          input,
          write: () => service.addAutomaticUpdate({ due: maintenance, input }),
        });
        if (!posted) {
          logger.debug(
            `Maintenance "${maintenance.title}" changed in the meantime, not moved to ${statusChange}`,
          );
          continue;
        }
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
