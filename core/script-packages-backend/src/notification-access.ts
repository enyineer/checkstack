import {
  createRuleGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type RuleGatedAuthClient,
} from "@checkstack/notification-backend-api";
import {
  scriptPackagesAccess,
  scriptPackagesTarget,
} from "@checkstack/script-packages-common";

/**
 * Who may read (follow and receive) script-package vulnerability
 * notifications: holders of the script-packages read rule, the rule that
 * already shows the audit findings. The installed tree has no per-object
 * grants, so a team channel gets them only while a current manager of the
 * team holds the rule.
 */
export function createScriptPackagesNotificationAccessResolver({
  authClient,
}: {
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [scriptPackagesTarget.targetTypeId],
    readRule: scriptPackagesAccess.read,
    authClient,
  });
}
