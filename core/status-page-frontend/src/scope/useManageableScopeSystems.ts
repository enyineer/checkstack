import { useMemo } from "react";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { useManageableResources } from "@checkstack/auth-frontend";
import {
  statusPageAccess,
  statusPageResourceTypes,
  type StatusPageScopeOptions,
  type StatusPageScopeSystem,
} from "@checkstack/status-page-common";

const getSystemId = (system: StatusPageScopeSystem) => system.id;

/**
 * The systems the builder's pickers should OFFER: those the caller may manage
 * (a global grant, or a team role on the system), plus the ones the page
 * already references. A caller who holds `statuspage.page.manage` globally
 * may reference any system, so they keep the full list. When the system owner
 * contributed no access rule, every system is offered.
 */
export function useManageableScopeSystems({
  systems,
  systemAccess,
  keepIds,
}: {
  systems: StatusPageScopeSystem[];
  systemAccess: StatusPageScopeOptions["systemAccess"];
  keepIds: string[];
}): { systems: StatusPageScopeSystem[]; loading: boolean } {
  const accessApi = useApi(accessApiRef);
  const { allowed: holdsPageManage } = accessApi.useAccess(
    statusPageAccess.page.manage,
  );
  const scoped = useManageableResources({
    // Without a contributed rule there is nothing to filter on.
    items: systemAccess ? systems : [],
    getId: getSystemId,
    accessRule: systemAccess?.accessRule ?? statusPageAccess.page.manage,
    objectType: systemAccess?.objectType ?? statusPageResourceTypes.page,
    keepIds,
    allowAllOverride: holdsPageManage,
  });
  return useMemo(
    () =>
      systemAccess
        ? { systems: scoped.manageable, loading: scoped.loading }
        : { systems, loading: false },
    [systemAccess, scoped.manageable, scoped.loading, systems],
  );
}
