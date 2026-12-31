import type {
  NotificationStrategyRegistry,
  RegisteredNotificationStrategy,
} from "@checkstack/notification-backend-api";
import { enabledStrategies, isChannelConfigured } from "./channel-state";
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
  const enabled = await enabledStrategies({ strategies: all, strategyService });
  const usable = enabled
    .filter(({ strategy, config }) => isChannelConfigured({ strategy, stored: config }))
    .map(({ strategy }) => strategy);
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
      // Nothing is sent to a channel whose personal settings cannot be read.
      const unreadable = new Set<string>();
      const preferences = await strategyService.getUserPreferences({
        userId,
        strategyIds,
        onUnreadable: ({ strategyId }) => unreadable.add(strategyId),
      });
      const userEmail = await emailOf({ userId });
      const reaches = async (strategy: RegisteredNotificationStrategy) => {
        if (unreadable.has(strategy.qualifiedId)) return false;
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
