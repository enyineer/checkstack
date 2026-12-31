import { useMemo } from "react";
import { useApi, accessApiRef } from "@checkstack/frontend-api";
import { CatalogApi } from "./rpc-contract";
import { catalogAccess, catalogResourceTypes } from "./access";
import {
  resolveCatalogEntryActions,
  type CatalogEntryActions,
} from "./catalog-entry-points";

/**
 * Which "go edit the catalog" entry points the current user should see, for
 * global managers AND team-scoped managers/creators alike. Shared by the
 * catalog browse page and the dashboard so both surfaces gate identically.
 *
 * - Surface verdict: `useCanAccessType` on the system manage rule (global rule,
 *   or any team grant - editor/owner on a system or a `creator` grant), the
 *   same decision the management route guard makes.
 * - Create verdict: derived from the `createSystem` contract.
 */
export const useCatalogEntryActions = (): CatalogEntryActions & {
  loading: boolean;
} => {
  const accessApi = useApi(accessApiRef);
  const { allowed: canCreateSystem, loading: createLoading } =
    accessApi.useProcedureAccess(CatalogApi.contract.createSystem);
  const { allowed: canAccessManagement, loading: surfaceLoading } =
    accessApi.useCanAccessType({
      accessRule: catalogAccess.system.manage,
      objectType: catalogResourceTypes.system,
    });
  const loading = createLoading || surfaceLoading;

  return useMemo(
    () => ({
      ...resolveCatalogEntryActions({
        canAccessManagement,
        canCreateSystem,
        loading,
      }),
      loading,
    }),
    [canAccessManagement, canCreateSystem, loading],
  );
};
