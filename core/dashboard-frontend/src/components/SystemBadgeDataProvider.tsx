import React, { createContext, useContext, useCallback, useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  type SystemHealthStatusResponse,
} from "@checkstack/healthcheck-common";
import {
  IncidentApi,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import {
  MaintenanceApi,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";

/**
 * Data structure for system badge data.
 */
export interface SystemBadgeData {
  health?: SystemHealthStatusResponse;
  incidents: IncidentWithSystems[];
  maintenances: MaintenanceWithSystems[];
}

/**
 * Context value provided by SystemBadgeDataProvider.
 */
interface SystemBadgeDataContextValue {
  getSystemBadgeData: (systemId: string) => SystemBadgeData | undefined;
  loading: boolean;
}

const SystemBadgeDataContext = createContext<
  SystemBadgeDataContextValue | undefined
>(undefined);

interface SystemBadgeDataProviderProps {
  systemIds: string[];
  /**
   * Read health for this ONE environment instead of the cross-environment
   * rollup. Omitted = the rollup. A surface scoped to an environment passes the
   * selected one so its health agrees with its other (environment-scoped) inputs.
   */
  environmentId?: string | null;
  children: React.ReactNode;
}

/**
 * Provider that bulk-fetches badge data (health, incidents, maintenances)
 * for multiple systems using TanStack Query and provides it via context.
 *
 * Realtime invalidation of `[["healthcheck"]]`, `[["incident"]]`, and
 * `[["maintenance"]]` is handled centrally by SignalAutoInvalidator — no
 * per-component signal handlers needed here.
 */
/**
 * The bulk reads {@link SystemBadgeDataProvider} makes. A filler that mounts
 * it spreads this into its `reads` / `optionalReads`.
 */
export const systemBadgeDataReads = [
  HealthCheckApi.contract.getBulkSystemHealthStatus,
  IncidentApi.contract.getBulkIncidentsForSystems,
  MaintenanceApi.contract.getBulkMaintenancesForSystems,
] as const;

export const SystemBadgeDataProvider: React.FC<
  SystemBadgeDataProviderProps
> = ({ systemIds, environmentId, children }) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const incidentClient = usePluginClient(IncidentApi);
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const hasSystems = systemIds.length > 0;

  // -------------------------------------------------------------------------
  // BULK QUERIES
  // -------------------------------------------------------------------------
  // Each bulk read is gated on its OWN contract (`useGatedQuery`): the
  // health / incident / maintenance bulk reads are `parentRecord` on the
  // systems, so a team member with a grant on a system reads its badges, and a
  // caller who may not read a source never fires a guaranteed 403 (the badge
  // for that source is simply absent). A hand-picked global rule here hid the
  // health of team-owned systems ("No data" on the Systems page).

  const healthRead = healthCheckClient.getBulkSystemHealthStatus.useGatedQuery(
    { systemIds, environmentId: environmentId ?? undefined },
    { enabled: hasSystems, staleTime: 30_000 },
  );
  const incidentRead = incidentClient.getBulkIncidentsForSystems.useGatedQuery(
    { systemIds },
    { enabled: hasSystems, staleTime: 30_000 },
  );
  const maintenanceRead =
    maintenanceClient.getBulkMaintenancesForSystems.useGatedQuery(
      { systemIds },
      { enabled: hasSystems, staleTime: 30_000 },
    );

  // Badges only flag a state (a health status, an open incident, a running
  // maintenance); a source that is not ready contributes no badge, which
  // never claims "healthy" (a missing health status renders as "no data").
  const healthData = readyData(healthRead);
  const incidentData = readyData(incidentRead);
  const maintenanceData = readyData(maintenanceRead);

  const loading =
    healthRead.state === "loading" ||
    incidentRead.state === "loading" ||
    maintenanceRead.state === "loading";

  // -------------------------------------------------------------------------
  // CONTEXT VALUE
  // -------------------------------------------------------------------------

  const getSystemBadgeData = useCallback(
    (systemId: string): SystemBadgeData | undefined => {
      const health = healthData?.statuses[systemId];
      const incidents = incidentData?.incidents[systemId];
      const maintenances = maintenanceData?.maintenances[systemId];

      // Return undefined if no data loaded yet
      if (!health && !incidents && !maintenances) {
        return undefined;
      }

      return {
        health,
        incidents: incidents || [],
        maintenances: maintenances || [],
      };
    },
    [healthData, incidentData, maintenanceData]
  );

  const contextValue = useMemo(
    () => ({
      getSystemBadgeData,
      loading,
    }),
    [getSystemBadgeData, loading]
  );

  return (
    <SystemBadgeDataContext.Provider value={contextValue}>
      {children}
    </SystemBadgeDataContext.Provider>
  );
};

export function useSystemBadgeData(): SystemBadgeDataContextValue {
  const context = useContext(SystemBadgeDataContext);
  if (!context) {
    throw new Error(
      "useSystemBadgeData must be used within a SystemBadgeDataProvider"
    );
  }
  return context;
}

export function useSystemBadgeDataOptional():
  | SystemBadgeDataContextValue
  | undefined {
  return useContext(SystemBadgeDataContext);
}
