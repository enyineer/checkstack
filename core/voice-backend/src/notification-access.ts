import {
  createRuleGatedAccessResolver,
  type NotificationResourceAccessResolver,
  type RuleGatedAuthClient,
} from "@checkstack/notification-backend-api";
import { phoneProviderTarget, voiceAccess } from "@checkstack/voice-common";

/** Who may follow and receive phone provider messages: whoever may manage the provider. */
export function createPhoneProviderNotificationAccessResolver({
  authClient,
}: {
  authClient: RuleGatedAuthClient;
}): NotificationResourceAccessResolver {
  return createRuleGatedAccessResolver({
    targetTypeIds: [phoneProviderTarget.id],
    readRule: voiceAccess.provider,
    authClient,
  });
}
