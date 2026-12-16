import React, { createContext, useCallback, useContext, useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  IncidentApi,
  type IncidentWithSystems,
} from "@checkstack/incident-common";

/** What {@link SystemIncidentBadgeDataProvider} offers to the badges below it. */
interface SystemIncidentBadgeDataValue {
  /** The open incidents of a system (empty when none), `undefined` until read. */
  getIncidents: (systemId: string) => IncidentWithSystems[] | undefined;
}

const SystemIncidentBadgeDataContext = createContext<
  SystemIncidentBadgeDataValue | undefined
>(undefined);

/**
 * Bulk-fetches the open incidents of `systemIds` once and provides them to the
 * incident badges below, so a list of systems does not issue one read per row.
 * The read is gated on its own contract: a caller who may not read incidents
 * never fires a guaranteed 403 and the badge is simply absent.
 */
export const SystemIncidentBadgeDataProvider: React.FC<{
  systemIds: string[];
  children: React.ReactNode;
}> = ({ systemIds, children }) => {
  const client = usePluginClient(IncidentApi);
  const read = client.getBulkIncidentsForSystems.useGatedQuery(
    { systemIds },
    { enabled: systemIds.length > 0, staleTime: 30_000 },
  );
  const data = readyData(read);

  const getIncidents = useCallback(
    (systemId: string) => data?.incidents[systemId],
    [data],
  );
  const value = useMemo(() => ({ getIncidents }), [getIncidents]);

  return (
    <SystemIncidentBadgeDataContext.Provider value={value}>
      {children}
    </SystemIncidentBadgeDataContext.Provider>
  );
};

/** The surrounding bulk provider, or `undefined` outside one (read per badge). */
export function useSystemIncidentBadgeDataOptional():
  | SystemIncidentBadgeDataValue
  | undefined {
  return useContext(SystemIncidentBadgeDataContext);
}
