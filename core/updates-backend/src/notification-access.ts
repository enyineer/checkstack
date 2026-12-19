import {
  createRuleGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type RuleGatedAuthClient,
} from "@checkstack/notification-backend-api";
import { updatesAccess, updatesTarget } from "@checkstack/updates-common";

/**
 * Who may read (follow and receive) update notifications: holders of the
 * updates settings read rule. The target is the platform's releases, which
 * carry no per-object grants, so a team channel gets them only while a current
 * manager of the team holds the rule.
 */
export function createUpdatesNotificationAccessResolver({
  authClient,
}: {
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [updatesTarget.targetTypeId],
    readRule: updatesAccess.settings,
    authClient,
  });
}
