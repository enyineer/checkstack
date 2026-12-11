import type { ContributedOption, OptionsResolverArgs } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";

/**
 * Options of every user picker (`AUTH_USER_OPTIONS_RESOLVER`). Listing users
 * needs `users.read`; for anyone without it the call fails and a templating
 * field falls back to entering an id or a template.
 */
export async function resolveUserOptions({
  rpcApi,
}: OptionsResolverArgs): Promise<ContributedOption[]> {
  const users = await rpcApi.forPlugin(AuthApi).getUsers();
  return users
    .map((user) => ({
      value: user.id,
      label: user.name || user.email,
      description: user.name ? user.email : undefined,
    }))
    .toSorted((a, b) => a.label.localeCompare(b.label));
}
