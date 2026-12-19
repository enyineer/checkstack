import {
  createResourceGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type ResourceGatedAuthClient,
} from "@checkstack/notification-backend-api";
import {
  telemetrySourceResource,
  telemetrySourceTarget,
} from "@checkstack/telemetry-common";

/**
 * Who may read (follow and receive) notifications about a telemetry source:
 * the same decision the sources list uses. A person needs the global source
 * read rule or a team grant on the source; a team channel needs the team's own
 * grant (direct or inherited through a linked system).
 */
export function createTelemetrySourceNotificationAccessResolver({
  authClient,
}: {
  authClient: ResourceGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createResourceGatedAccessResolver({
    targetTypeIds: [telemetrySourceTarget.targetTypeId],
    objectType: telemetrySourceResource.type,
    readRule: telemetrySourceResource.rules.read,
    authClient,
  });
}
