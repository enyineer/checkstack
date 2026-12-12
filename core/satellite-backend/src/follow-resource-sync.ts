import type { InferClient } from "@checkstack/common";
import type { NotificationApi } from "@checkstack/notification-common";
import { satelliteTarget } from "@checkstack/satellite-common";
import type { SatelliteFollowResourceSync } from "./service";

/**
 * Best-effort sync of satellites into the notification resource registry. A
 * failure is logged: the next boot re-seeds every satellite.
 */
export function createSatelliteFollowResourceSync({
  notificationClient,
  logger,
}: {
  notificationClient: Pick<
    InferClient<typeof NotificationApi>,
    "upsertNotificationResource" | "removeNotificationResource"
  >;
  logger: { warn: (message: string) => void };
}): SatelliteFollowResourceSync {
  return {
    upsert: async ({ id, name }) => {
      try {
        await notificationClient.upsertNotificationResource({
          targetTypeId: satelliteTarget.targetTypeId,
          resource: { resourceKey: id, displayLabel: name },
        });
      } catch (error) {
        logger.warn(`Could not sync satellite ${id} for follows: ${String(error)}`);
      }
    },
    remove: async ({ id }) => {
      try {
        await notificationClient.removeNotificationResource({
          targetTypeId: satelliteTarget.targetTypeId,
          resourceKey: id,
        });
      } catch (error) {
        logger.warn(`Could not remove follows of satellite ${id}: ${String(error)}`);
      }
    },
  };
}
