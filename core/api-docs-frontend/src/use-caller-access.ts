import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { CallerAccess } from "@checkstack/api-docs-common";

/**
 * What the signed-in caller holds, from the same queries the access gates use
 * (global rules, team grants per role level, types a team may create), so the
 * "My access" verdicts include team-scoped users. `caller` is undefined while
 * any of them is still loading.
 */
export function useCallerAccess(): { caller: CallerAccess | undefined; loading: boolean } {
  const auth = usePluginClient(AuthApi);
  const rules = auth.getMyAccessRules.useGatedQuery({});
  const grants = auth.myTeamGrantTypes.useGatedQuery({});

  const loading = [rules, grants].some((query) => query.state === "loading");
  // The verdicts need the caller's own rules; a failed or denied grant read
  // counts as "no grants" (it only narrows "You can call").
  const grantedRules = readyData(rules)?.accessRules;
  const teamGrants = readyData(grants);

  const caller = useMemo<CallerAccess | undefined>(() => {
    if (loading || !grantedRules) return;
    return {
      grantedRules,
      creatableTypes: new Set(teamGrants?.create),
      accessibleTypes: {
        read: new Set(teamGrants?.read),
        operate: new Set(teamGrants?.operate),
        manage: new Set(teamGrants?.manage),
      },
    };
  }, [loading, grantedRules, teamGrants]);

  return { caller, loading };
}
