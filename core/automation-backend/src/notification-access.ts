import {
  createResourceGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type ResourceGatedAuthClient,
} from "@checkstack/notification-backend-api";
import {
  automationAccess,
  automationResourceTypes,
  automationTarget,
} from "@checkstack/automation-common";

/**
 * Who may read (follow and receive) notifications about an automation's
 * problems: the same decision the automation list uses. A person needs the
 * global automation read rule or a team grant on the automation; a team
 * channel needs the team's own grant on it.
 */
export function createAutomationNotificationAccessResolver({
  authClient,
}: {
  authClient: ResourceGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createResourceGatedAccessResolver({
    targetTypeIds: [automationTarget.targetTypeId],
    objectType: automationResourceTypes.automation,
    readRule: automationAccess.read,
    authClient,
  });
}
