import type { AdvisoryLockService } from "@checkstack/backend-api";

export const SUBSCRIPTION_CONVERSION_LOCK_KEY = "automation-webhook-subscription-conversion";

/**
 * The work of the upgrade step that turns webhook subscriptions into
 * automations, for `runUpgradeStep`. One instance converts at a time.
 *
 * At start the definition upgrade and the secret backfill run after this step.
 * A retry comes later than both, so it runs them again for the automations it
 * converted, also when only some of the subscriptions could be converted.
 */
export function createWebhookSubscriptionStep({
  advisoryLock,
  convertSubscriptions,
  upgradeDefinitions,
  scheduleSecretBackfill,
}: {
  advisoryLock: Pick<AdvisoryLockService, "withXactLock">;
  convertSubscriptions: () => Promise<unknown>;
  upgradeDefinitions: () => Promise<unknown>;
  scheduleSecretBackfill: () => void;
}): (args: { isRetry: boolean }) => Promise<void> {
  const convert = () =>
    advisoryLock.withXactLock({
      key: SUBSCRIPTION_CONVERSION_LOCK_KEY,
      fn: convertSubscriptions,
    });

  return async ({ isRetry }) => {
    if (!isRetry) {
      await convert();
      return;
    }
    try {
      await convert();
    } finally {
      try {
        await upgradeDefinitions();
      } finally {
        scheduleSecretBackfill();
      }
    }
  };
}
