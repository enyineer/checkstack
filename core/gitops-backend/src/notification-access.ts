import {
  createRuleGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type RuleGatedAuthClient,
} from "@checkstack/notification-backend-api";
import { gitopsAccess, gitopsProviderTarget } from "@checkstack/gitops-common";

/**
 * Who may read (follow and receive) GitOps sync-health notifications: holders
 * of the provider read rule (the rule that gates the "GitOps sync failing"
 * problem). Providers have no per-object grants, so a team channel gets them
 * only while a current manager of the team holds the rule.
 */
export function createGitopsNotificationAccessResolver({
  authClient,
}: {
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [gitopsProviderTarget.targetTypeId],
    readRule: gitopsAccess.provider.read,
    authClient,
  });
}
