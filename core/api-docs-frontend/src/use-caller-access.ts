import { useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { CallerAccess } from "@checkstack/api-docs-common";

const EMPTY: ReadonlySet<string> = new Set();

/**
 * What the signed-in caller holds, from the same queries the access gates use
 * (global rules, team creator/manager types, team grants per role level), so the
 * "My access" verdicts include team-scoped users. `caller` is undefined while
 * any of them is still loading.
 */
export function useCallerAccess(): { caller: CallerAccess | undefined; loading: boolean } {
  const auth = usePluginClient(AuthApi);
  const rules = auth.getMyAccessRules.useGatedQuery({});
  const manageable = auth.myManageableTypes.useGatedQuery({});
  const read = auth.myAccessibleTypes.useGatedQuery({ action: "read", objectGrantsOnly: true });
  const operate = auth.myAccessibleTypes.useGatedQuery({ action: "operate", objectGrantsOnly: true });
  const manage = auth.myAccessibleTypes.useGatedQuery({ action: "manage", objectGrantsOnly: true });

  const loading = [rules, manageable, read, operate, manage].some(
    (query) => query.state === "loading",
  );
  // The "My access" verdicts need the caller's own rules; a failed or denied
  // grant read counts as "no grants" (it only narrows "You can call").
  const readTypes = readyData(read)?.types;
  const operateTypes = readyData(operate)?.types;
  const manageTypes = readyData(manage)?.types;
  const manageableTypes = readyData(manageable)?.types;
  const grantedRules = readyData(rules)?.accessRules;

  const caller = useMemo<CallerAccess | undefined>(() => {
    if (loading || !grantedRules) return;
    return {
      grantedRules,
      manageableTypes: manageableTypes ? new Set(manageableTypes) : EMPTY,
      accessibleTypes: {
        read: readTypes ? new Set(readTypes) : EMPTY,
        operate: operateTypes ? new Set(operateTypes) : EMPTY,
        manage: manageTypes ? new Set(manageTypes) : EMPTY,
      },
    };
  }, [loading, grantedRules, manageableTypes, readTypes, operateTypes, manageTypes]);

  return { caller, loading };
}
