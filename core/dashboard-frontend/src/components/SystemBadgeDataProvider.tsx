import React, { createContext, useContext, useCallback, useMemo } from "react";
import {
  accessApiRef,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  type SystemHealthStatusResponse,
} from "@checkstack/healthcheck-common";
import {
  IncidentApi,
  incidentAccess,
  incidentResourceTypes,
  type IncidentWithSystems,
} from "@checkstack/incident-common";
import {
  MaintenanceApi,
  maintenanceAccess,
  maintenanceResourceTypes,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import { badgeQueryEnabled } from "./system-badge-gates.logic";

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
export const SystemBadgeDataProvider: React.FC<
  SystemBadgeDataProviderProps
> = ({ systemIds, environmentId, children }) => {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const incidentClient = usePluginClient(IncidentApi);
  const maintenanceClient = usePluginClient(MaintenanceApi);
  const accessApi = useApi(accessApiRef);

  // Each bulk query is gated on the rule its procedure declares, so a caller
  // that may not read incidents / maintenance / health status never fires a
  // guaranteed 403 (and the badge for that source is simply absent). The
  // incident and maintenance reads are team-scopable, so a team grant opens
  // them too.
  const { allowed: canReadHealth } = accessApi.useProcedureAccess(
    HealthCheckApi.contract.getBulkSystemHealthStatus,
  );
  const { allowed: canReadIncidents } = accessApi.useCanAccessType({
    accessRule: incidentAccess.incident.read,
    objectType: incidentResourceTypes.incident,
  });
  const { allowed: canReadMaintenances } = accessApi.useCanAccessType({
    accessRule: maintenanceAccess.maintenance.read,
    objectType: maintenanceResourceTypes.maintenance,
  });
  const hasSystems = systemIds.length > 0;

  // -------------------------------------------------------------------------
  // BULK QUERIES
  // -------------------------------------------------------------------------

  // Fetch bulk health status
  const { data: healthData, isLoading: healthLoading } =
    healthCheckClient.getBulkSystemHealthStatus.useQuery(
      { systemIds, environmentId: environmentId ?? undefined },
      {
        enabled: badgeQueryEnabled({ hasSystems, allowed: canReadHealth }),
        staleTime: 30_000,
      }
    );

  // Fetch bulk incidents
  const { data: incidentData, isLoading: incidentLoading } =
    incidentClient.getBulkIncidentsForSystems.useQuery(
      { systemIds },
      {
        enabled: badgeQueryEnabled({ hasSystems, allowed: canReadIncidents }),
        staleTime: 30_000,
      }
    );

  // Fetch bulk maintenances
  const { data: maintenanceData, isLoading: maintenanceLoading } =
    maintenanceClient.getBulkMaintenancesForSystems.useQuery(
      { systemIds },
      {
        enabled: badgeQueryEnabled({
          hasSystems,
          allowed: canReadMaintenances,
        }),
        staleTime: 30_000,
      }
    );

  const loading = healthLoading || incidentLoading || maintenanceLoading;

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
