import React, { createContext, useCallback, useContext, useMemo } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  type SystemHealthStatusResponse,
} from "@checkstack/healthcheck-common";

/** What {@link SystemHealthBadgeDataProvider} offers to the badges below it. */
interface SystemHealthBadgeDataValue {
  /** The bulk-read health of a system, `undefined` until (or unless) it was read. */
  getHealth: (systemId: string) => SystemHealthStatusResponse | undefined;
  loading: boolean;
}

const SystemHealthBadgeDataContext = createContext<
  SystemHealthBadgeDataValue | undefined
>(undefined);

/**
 * The bulk read {@link SystemHealthBadgeDataProvider} makes. A filler that
 * mounts it spreads this into its `reads` / `optionalReads`.
 */
export const systemHealthBadgeDataReads = [
  HealthCheckApi.contract.getBulkSystemHealthStatus,
] as const;

/**
 * Bulk-fetches the health of `systemIds` once and provides it to the health
 * badges below (`useSystemHealthBadgeDataOptional`), so a list of systems does
 * not issue one health read per row.
 *
 * The read is gated on its own contract (`useGatedQuery`): a team member with a
 * grant on a system reads its badge, and a caller who may not read health never
 * fires a guaranteed 403 (the badge is simply absent). Realtime invalidation of
 * `[["healthcheck"]]` is central (SignalAutoInvalidator).
 */
export const SystemHealthBadgeDataProvider: React.FC<{
  systemIds: string[];
  /**
   * Read health for this ONE environment instead of the cross-environment
   * rollup. Omitted = the rollup.
   */
  environmentId?: string | null;
  children: React.ReactNode;
}> = ({ systemIds, environmentId, children }) => {
  const client = usePluginClient(HealthCheckApi);
  const read = client.getBulkSystemHealthStatus.useGatedQuery(
    { systemIds, environmentId: environmentId ?? undefined },
    { enabled: systemIds.length > 0, staleTime: 30_000 },
  );
  // A badge only flags a problem state; a read that is not ready contributes
  // no badge, which never claims "healthy".
  const data = readyData(read);
  const loading = read.state === "loading";

  const getHealth = useCallback(
    (systemId: string) => data?.statuses[systemId],
    [data],
  );
  const value = useMemo(() => ({ getHealth, loading }), [getHealth, loading]);

  return (
    <SystemHealthBadgeDataContext.Provider value={value}>
      {children}
    </SystemHealthBadgeDataContext.Provider>
  );
};

/** The surrounding bulk provider, or `undefined` outside one (read per badge). */
export function useSystemHealthBadgeDataOptional():
  | SystemHealthBadgeDataValue
  | undefined {
  return useContext(SystemHealthBadgeDataContext);
}

/** Like the optional hook, but the provider is required. */
export function useSystemHealthBadgeData(): SystemHealthBadgeDataValue {
  const value = useContext(SystemHealthBadgeDataContext);
  if (!value) {
    throw new Error(
      "useSystemHealthBadgeData must be used within a SystemHealthBadgeDataProvider",
    );
  }
  return value;
}
