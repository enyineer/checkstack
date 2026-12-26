import { usePluginClient, type AccessFailure } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  NO_TEAM_GRANTS,
  teamGrantTypes,
  type TeamGrantTypes,
} from "@checkstack/common";

/**
 * One set of `Set`s per query result, so every consumer of the same answer gets
 * the same object (React Query keeps `data` referentially stable until it
 * changes) and can use it in a memo dependency.
 *
 * @perCopy computed from the query result itself.
 */
const grantsByData = new WeakMap<object, TeamGrantTypes>();

function grantsOf(data: Parameters<typeof teamGrantTypes>[0]): TeamGrantTypes {
  let grants = grantsByData.get(data);
  if (!grants) {
    grants = teamGrantTypes(data);
    grantsByData.set(data, grants);
  }
  return grants;
}

/**
 * The resource types the caller's teams hold grants on, per level: the team half
 * of every gate decision (route guard, sidebar, settings, palette, page and
 * control access). ONE query with one key serves them all, so React Query
 * dedupes it. It needs a session: pass `enabled: false` for a guest, or when a
 * global rule already decided.
 */
export const useTeamGrants = ({
  enabled,
}: {
  enabled: boolean;
}): { grants: TeamGrantTypes; loading: boolean; failure?: AccessFailure } => {
  const authClient = usePluginClient(AuthApi);
  const { data, isLoading, failure } = authClient.myTeamGrantTypes.useAccessFactQuery(
    {},
    { enabled },
  );
  return {
    grants: data ? grantsOf(data) : NO_TEAM_GRANTS,
    loading: isLoading,
    failure,
  };
};
