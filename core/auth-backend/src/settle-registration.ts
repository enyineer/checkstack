import type { SettingsService } from "@checkstack/backend-api";
import { registrationSettings } from "@checkstack/auth-common";

/**
 * Stores whether people may sign up, once, at the first start that finds no
 * stored choice. Before 1.0 the default was on and was never written down, so
 * an installation that already has users keeps it on. A new one starts with it
 * off.
 *
 * Runs before the first request is served: nobody can become the first user
 * between the check and the write. Several instances may run it at once, they
 * write the same value.
 */
export async function settleRegistration({
  settings,
  hasUsers,
}: {
  settings: Pick<SettingsService, "find" | "set">;
  hasUsers: () => Promise<boolean>;
}): Promise<void> {
  if ((await settings.find(registrationSettings)) !== undefined) return;
  await settings.set({
    def: registrationSettings,
    value: {
      ...registrationSettings.default,
      allowRegistration: await hasUsers(),
    },
  });
}
