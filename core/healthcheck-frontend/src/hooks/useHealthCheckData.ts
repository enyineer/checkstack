import { useMemo, useRef } from "react";
import {
  usePluginClient,
  accessApiRef,
  useApi,
} from "@checkstack/frontend-api";
import { HealthCheckApi } from "../api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
  HEALTH_CHECK_RUN_COMPLETED,
} from "@checkstack/healthcheck-common";
import {
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import { useSignal } from "@checkstack/signal-frontend";
import type {
  HealthCheckDiagramSlotContext,
  TypedAggregatedBucket,
} from "@checkstack/healthcheck-common";

type AggregatedHistory = Awaited<
  ReturnType<
    ReturnType<
      typeof usePluginClient<typeof HealthCheckApi>
    >["getDetailedAggregatedHistory"]["call"]
  >
>;

interface UseHealthCheckDataProps {
  systemId: string;
  configurationId: string;
  strategyId: string;
  dateRange: {
    startDate: Date;
    endDate: Date;
  };
  /** Filter by source: "local" = core only, satellite UUID = specific satellite, undefined = all */
  sourceFilter?: string;
  /**
   * Restrict the chart's aggregated buckets to a single environment
   * (server-side DB filter across the raw / hourly / daily tiers the
   * aggregation engine reads). `null` → env-less slice; `undefined` → no
   * env filter (all envs of the (system, configuration)). Threaded from
   * the overview's per-(check, environment) row, so the drawer's charts
   * see only the env the operator clicked.
   */
  environmentId?: string | null;
  /** Whether the date range is a rolling preset (e.g., 'Last 7 days') that should auto-update */
  isRollingPreset?: boolean;
  /** Callback to update the date range (e.g., to refresh endDate to current time) */
  onDateRangeRefresh?: (newEndDate: Date) => void;
}

interface UseHealthCheckDataResult {
  /** The context to pass to HealthCheckDiagramSlot */
  context: HealthCheckDiagramSlotContext | undefined;
  /** Whether data is currently loading (no previous data available) */
  loading: boolean;
  /** Whether data is being fetched (even if previous data is shown) */
  isFetching: boolean;
  /** Whether user has access to view detailed data */
  hasAccess: boolean;
  /** Whether access is still loading */
  accessLoading: boolean;
  /** Bucket interval in seconds */
  bucketIntervalSeconds: number | undefined;
  /** The history read failed (never shown as "no data"). */
  error: Error | undefined;
  /** Re-run the history read. */
  refetch: () => void;
}

/**
 * Hook that handles fetching health check data for chart visualization.
 * Always uses aggregated data with a fixed number of target points (500)
 * for consistent chart rendering regardless of the selected time range.
 *
 * The backend's cross-tier aggregation engine automatically selects
 * the appropriate data source (raw, hourly, or daily) based on the
 * time range and aggregates it to the target number of points.
 *
 * Returns a ready-to-use context for HealthCheckDiagramSlot.
 */
export function useHealthCheckData({
  systemId,
  configurationId,
  strategyId,
  dateRange,
  sourceFilter,
  environmentId,
  isRollingPreset = false,
  onDateRangeRefresh,
}: UseHealthCheckDataProps): UseHealthCheckDataResult {
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const accessApi = useApi(accessApiRef);

  // Access state: detailed run data is a MANAGER surface - global manage, a
  // team grant on THIS configuration, or manage access to THIS system (a
  // system's owning team sees its runs) - matching the backend's
  // (configuration, system) authorization of getDetailedAggregatedHistory.
  const {
    hasGlobal,
    canAccess,
    loading: configAccessLoading,
  } = accessApi.useResourceAccess({
    accessRule: healthCheckAccess.configuration.manage,
    objectType: healthCheckResourceTypes.configuration,
    resourceIds: [configurationId],
  });
  const {
    hasGlobal: hasGlobalSystemManage,
    canAccess: canManageSystem,
    loading: systemAccessLoading,
  } = accessApi.useResourceAccess({
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    resourceIds: [systemId],
  });
  const accessLoading = configAccessLoading || systemAccessLoading;
  const hasAccess =
    hasGlobal ||
    canAccess(configurationId) ||
    hasGlobalSystemManage ||
    canManageSystem(systemId);

  // Always use aggregated data with fixed target points.
  // Realtime refetches happen via SignalAutoInvalidator (auto-invalidates
  // `[["healthcheck"]]` on HEALTH_CHECK_RUN_COMPLETED).
  const historyRead =
    healthCheckClient.getDetailedAggregatedHistory.useGatedQuery(
      {
        systemId,
        configurationId,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        sourceFilter,
        environmentId: environmentId ?? undefined,
        targetPoints: 500,
      },
      {
        enabled: !!systemId && !!configurationId && hasAccess && !accessLoading,
        // Keep previous data visible during refetch to prevent layout shift
        placeholderData: (prev: AggregatedHistory | undefined) => prev,
      },
    );
  const aggregatedData =
    historyRead.state === "ready" ? historyRead.data : undefined;
  const isLoading = historyRead.state === "loading";

  // For rolling presets, we still need an explicit signal handler to advance
  // the endDate alongside cache invalidation — this is UI state (date range),
  // not cache, so auto-invalidation is not enough.
  useSignal(HEALTH_CHECK_RUN_COMPLETED, ({ systemId: changedId }) => {
    if (
      changedId === systemId &&
      hasAccess &&
      !accessLoading &&
      isRollingPreset &&
      onDateRangeRefresh
    ) {
      onDateRangeRefresh(new Date());
    }
  });

  // Transform aggregated buckets
  const aggregatedBuckets = useMemo((): TypedAggregatedBucket<
    Record<string, unknown>
  >[] => {
    if (!aggregatedData?.buckets) return [];
    return aggregatedData.buckets as TypedAggregatedBucket<
      Record<string, unknown>
    >[];
  }, [aggregatedData]);

  const context = useMemo((): HealthCheckDiagramSlotContext | undefined => {
    if (!hasAccess || accessLoading) {
      return undefined;
    }

    // Don't create context with empty buckets during loading
    if (aggregatedBuckets.length === 0) {
      return undefined;
    }

    return {
      systemId,
      configurationId,
      strategyId,
      buckets: aggregatedBuckets,
    };
  }, [
    hasAccess,
    accessLoading,
    systemId,
    configurationId,
    strategyId,
    aggregatedBuckets,
  ]);

  // Keep previous valid context to prevent layout shift during refetch
  const previousContextRef = useRef<
    HealthCheckDiagramSlotContext | undefined
  >(undefined);
  if (context) {
    previousContextRef.current = context;
  }

  // Return previous context while loading to prevent layout shift
  const stableContext =
    context ?? (isLoading ? previousContextRef.current : undefined);

  // Only report loading when we don't have any context to show
  // This prevents showing loading spinner during refetch when we have previous data
  const loading = isLoading && !stableContext;

  return {
    context: stableContext,
    loading,
    isFetching: isLoading,
    hasAccess,
    accessLoading,
    bucketIntervalSeconds: aggregatedData?.bucketIntervalSeconds,
    error: historyRead.state === "error" ? historyRead.error : undefined,
    refetch: () => void historyRead.refetch(),
  };
}
