import type {
  OptionsPage,
  OptionsResolverArgs,
} from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";

/**
 * Options of every user picker (`AUTH_USER_OPTIONS_RESOLVER`). Listing users
 * needs `users.read`; for anyone without it the call fails and a templating
 * field falls back to entering an id or a template. The directory read has no
 * server-side search, so `query` filters the (complete) list here.
 */
export async function resolveUserOptions({
  rpcApi,
  query,
}: OptionsResolverArgs): Promise<OptionsPage> {
  const users = await rpcApi.forPlugin(AuthApi).getUsers();
  const needle = query?.trim().toLowerCase();
  const items = users
    .map((user) => ({
      value: user.id,
      label: user.name || user.email,
      description: user.name ? user.email : undefined,
    }))
    .filter(
      (option) =>
        !needle ||
        option.label.toLowerCase().includes(needle) ||
        option.description?.toLowerCase().includes(needle),
    )
    .toSorted((a, b) => a.label.localeCompare(b.label));
  return { items };
}
