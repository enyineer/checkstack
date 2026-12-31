import React, { createContext, useCallback, useContext, useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  MaintenanceApi,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";

/** What {@link SystemMaintenanceBadgeDataProvider} offers to the badges below it. */
interface SystemMaintenanceBadgeDataValue {
  /** The maintenances of a system (empty when none), `undefined` until read. */
  getMaintenances: (systemId: string) => MaintenanceWithSystems[] | undefined;
}

const SystemMaintenanceBadgeDataContext = createContext<
  SystemMaintenanceBadgeDataValue | undefined
>(undefined);

/**
 * Bulk-fetches the maintenances of `systemIds` once and provides them to the
 * maintenance badges below, so a list of systems does not issue one read per
 * row. The read is gated on its own contract: a caller who may not read
 * maintenance never fires a guaranteed 403 and the badge is simply absent.
 */
export const SystemMaintenanceBadgeDataProvider: React.FC<{
  systemIds: string[];
  children: React.ReactNode;
}> = ({ systemIds, children }) => {
  const client = usePluginClient(MaintenanceApi);
  const read = client.getBulkMaintenancesForSystems.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0, staleTime: 30_000 },
  );
  const data = readyData(read);

  const getMaintenances = useCallback(
    (systemId: string) => data?.maintenances[systemId],
    [data],
  );
  const value = useMemo(() => ({ getMaintenances }), [getMaintenances]);

  return (
    <SystemMaintenanceBadgeDataContext.Provider value={value}>
      {children}
    </SystemMaintenanceBadgeDataContext.Provider>
  );
};

/** The surrounding bulk provider, or `undefined` outside one (read per badge). */
export function useSystemMaintenanceBadgeDataOptional():
  | SystemMaintenanceBadgeDataValue
  | undefined {
  return useContext(SystemMaintenanceBadgeDataContext);
}
