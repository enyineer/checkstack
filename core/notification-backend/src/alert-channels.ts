import type {
  NotificationStrategyRegistry,
  RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { isChannelConfigured } from "./channel-state";
import { mapWithConcurrency } from "./concurrency";
import type { IdentityContactResolver } from "./external-delivery";
import { resolveContact } from "./resolve-contact";
import type { StrategyService } from "./strategy-service";

const PEOPLE_AT_ONCE = 5;

/**
 * Of these people, the ones no channel outside the app can reach right now:
 * nothing is set up or confirmed, or every channel they have is switched off.
 */
export async function usersWithoutAlertChannel({
  userIds,
  strategyRegistry,
  strategyService,
  emailOf,
  identityContacts,
}: {
  userIds: readonly string[];
  strategyRegistry: Pick<NotificationStrategyRegistry, "getStrategies">;
  strategyService: Pick<StrategyService, "getStrategySettings" | "getUserPreferences">;
  emailOf: (args: { userId: string }) => Promise<string | undefined>;
  identityContacts: IdentityContactResolver;
}): Promise<string[]> {
  const people = [...new Set(userIds)];
  const all = strategyRegistry.getStrategies();
  const settings = await strategyService.getStrategySettings({ strategies: all });
  const usable = all.filter((strategy) => {
    const stored = settings.get(strategy.qualifiedId);
    return (
      stored?.meta.enabled === true &&
      !stored.unreadable &&
      isChannelConfigured({ strategy, stored: stored.config })
    );
  });
  const personal = new Map<string, Map<string, string>>();
  for (const strategy of usable) {
    if (strategy.contactResolution.type !== "identity") continue;
    personal.set(
      strategy.qualifiedId,
      await identityContacts({ strategy, userIds: people }),
    );
  }
  const strategyIds = usable.map((strategy) => strategy.qualifiedId);
  const reachable = await mapWithConcurrency({
    items: people,
    limit: PEOPLE_AT_ONCE,
    fn: async (userId) => {
      const preferences = await strategyService.getUserPreferences({ userId, strategyIds });
      const userEmail = await emailOf({ userId });
      const reaches = async (strategy: RegisteredNotificationStrategy) => {
        const userPreference = preferences.get(strategy.qualifiedId);
        if (userPreference?.enabled === false) return false;
        const contact =
          personal.get(strategy.qualifiedId)?.get(userId) ??
          (strategy.contactResolution.type === "identity"
            ? undefined
            : await resolveContact({ strategy, userId, userEmail, userPreference }));
        return contact !== undefined;
      };
      const verdicts = await Promise.all(usable.map((strategy) => reaches(strategy)));
      return verdicts.includes(true);
    },
  });
  return people.filter((_, index) => !reachable[index]);
}
