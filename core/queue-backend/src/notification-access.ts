import {
  createRuleGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type RuleGatedAuthClient,
} from "@checkstack/notification-backend-api";
import { queueAccess, queueTarget } from "@checkstack/queue-common";

/**
 * Who may read (follow and receive) queue lag notifications: holders of the
 * queue settings read rule (the rule that gates the "Queue lag" problem). The
 * queue has no per-object grants, so a team channel gets them only while a
 * current manager of the team holds the rule.
 */
export function createQueueNotificationAccessResolver({
  authClient,
}: {
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [queueTarget.targetTypeId],
    readRule: queueAccess.settings.read,
    authClient,
  });
}
