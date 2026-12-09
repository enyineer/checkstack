import { useMemo } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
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
  const rules = auth.getMyAccessRules.useQuery({});
  const manageable = auth.myManageableTypes.useQuery({});
  const read = auth.myAccessibleTypes.useQuery({ action: "read", objectGrantsOnly: true });
  const operate = auth.myAccessibleTypes.useQuery({ action: "operate", objectGrantsOnly: true });
  const manage = auth.myAccessibleTypes.useQuery({ action: "manage", objectGrantsOnly: true });

  const loading =
    rules.isLoading || manageable.isLoading || read.isLoading || operate.isLoading || manage.isLoading;
  const readTypes = read.data?.types;
  const operateTypes = operate.data?.types;
  const manageTypes = manage.data?.types;
  const manageableTypes = manageable.data?.types;
  const grantedRules = rules.data?.accessRules;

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
