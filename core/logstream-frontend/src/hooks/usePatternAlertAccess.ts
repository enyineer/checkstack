import { useMemo } from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { useManageableResources } from "@checkstack/auth-frontend";
import {
  catalogAccess,
  CatalogApi,
  catalogResourceTypes,
  type System,
} from "@checkstack/catalog-common";
import { HealthCheckApi } from "@checkstack/healthcheck-common";

/** Stable id accessor: a fresh lambda per render would defeat the id memo. */
const getSystemId = (system: System): string => system.id;

/**
 * The systems the caller may attach a health check to (RLAC lock-step with
 * `createAndAssign`'s `parentScope` on `catalog.system` manage), from ONE
 * systems read shared by the gate and the dialog's picker.
 */
export function useManageableSystems(): {
  systems: System[];
  loading: boolean;
} {
  const catalogClient = usePluginClient(CatalogApi);
  const systemsQuery = catalogClient.listSystems.useQuery({});
  const items = useMemo(
    () => systemsQuery.data?.systems ?? [],
    [systemsQuery.data],
  );
  const { manageable, loading } = useManageableResources({
    items,
    getId: getSystemId,
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
  });
  return { systems: manageable, loading: systemsQuery.isLoading || loading };
}

/**
 * Entry gate of "Alert when this pattern appears": the bell is offered only to
 * a caller who may create the alert, i.e. may create a health check AND manage
 * at least one system to attach it to. Hidden while that is still unknown, so
 * the bell never shows up and then explains why it cannot be used. One call per
 * tab (never per row).
 */
export function useCanCreatePatternAlert(): boolean {
  const accessApi = useApi(accessApiRef);
  const { allowed } = accessApi.useSurfaceAccess(
    HealthCheckApi.contract.createAndAssign,
  );
  const { systems, loading } = useManageableSystems();
  return allowed && !loading && systems.length > 0;
}
