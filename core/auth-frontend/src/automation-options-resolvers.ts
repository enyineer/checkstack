import type {
  AutomationOptionsResolver,
  AutomationOptionsResolverContext,
} from "@checkstack/automation-common";
import { AuthApi, AUTH_USER_OPTIONS_RESOLVER } from "@checkstack/auth-common";

/**
 * Automation-editor picker over users. Listing users needs `users.read`; for
 * anyone without it the call fails and the field falls back to entering an
 * id or a template (the pick-or-template field handles that).
 */
export function buildAuthAutomationResolvers({
  rpcApi,
}: AutomationOptionsResolverContext): Record<string, AutomationOptionsResolver> {
  return {
    [AUTH_USER_OPTIONS_RESOLVER]: async () => {
      const users = await rpcApi.forPlugin(AuthApi).getUsers();
      return users
        .map((user) => ({
          value: user.id,
          label: user.name || user.email,
          description: user.name ? user.email : undefined,
        }))
        .toSorted((a, b) => a.label.localeCompare(b.label));
    },
  };
}
