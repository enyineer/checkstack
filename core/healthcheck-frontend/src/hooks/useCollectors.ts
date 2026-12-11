import { usePluginClient } from "@checkstack/frontend-api";
import { CollectorDto, HealthCheckApi } from "@checkstack/healthcheck-common";

interface UseCollectorsResult {
  collectors: CollectorDto[];
  loading: boolean;
  /** True once the query has SUCCEEDED (distinct from merely settled): on a
   * fetch error `loading` clears while `collectors` stays the `[]` default, so
   * callers that brand configured collectors "not installed" must gate on this,
   * not on `!loading`, to avoid a false positive on a transient error. */
  loaded: boolean;
  error: Error | undefined;
  refetch: () => void;
}

/**
 * Hook to fetch collectors for a given strategy.
 * @param strategyId - The strategy ID to fetch collectors for
 * @param options.enabled - Extra fetch gate ANDed with the strategy-id guard.
 *
 * `getCollectors` is type-scoped on the healthcheck type: the query runs
 * through `useGatedQuery`, so a caller without any health check grant (e.g. a
 * pure system manager, or a status reader on the run detail panel) gets no
 * collectors instead of a guaranteed 403.
 */
export function useCollectors(
  strategyId: string,
  options?: { enabled?: boolean },
): UseCollectorsResult {
  const healthCheckClient = usePluginClient(HealthCheckApi);

  const {
    data,
    isLoading: queryLoading,
    accessLoading,
    isSuccess: loaded,
    error: queryError,
    refetch,
  } = healthCheckClient.getCollectors.useGatedQuery(
    { strategyId },
    { enabled: !!strategyId && (options?.enabled ?? true) }
  );
  const loading = queryLoading || (!!strategyId && accessLoading);

  const collectors = data ?? [];
  const error = queryError ?? undefined;

  return {
    collectors,
    loading,
    loaded,
    error,
    refetch: () => void refetch(),
  };
}

/**
 * Check if a collector is built-in for a given strategy.
 * Built-in collectors are those registered by the same plugin as the strategy.
 */
export function isBuiltInCollector(
  collectorId: string,
  strategyId: string
): boolean {
  // Collector ID format: ownerPluginId.collectorId
  // Strategy ID typically equals its plugin ID
  return collectorId.startsWith(`${strategyId}.`);
}
