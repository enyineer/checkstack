import React, { useState, useCallback, useMemo } from "react";
import { ChevronRight, Server } from "lucide-react";
import { Satellite as SatelliteIcon } from "lucide-react";
import {
  catalogAccess,
  catalogResourceTypes,
} from "@checkstack/catalog-common";
import {
  ExtensionSlot,
  readyData,
  usePluginClient,
  useApi,
  accessApiRef,
} from "@checkstack/frontend-api";
import {
  HealthCheckApi,
  checkTypeLabel,
  scheduleLabel,
  healthCheckAccess,
  healthCheckResourceTypes,
  healthcheckRoutes,
} from "@checkstack/healthcheck-common";
import { SatelliteApi, satelliteAccess } from "@checkstack/satellite-common";
import { AnomalyApi } from "@checkstack/anomaly-common";
import { resolveRoute } from "@checkstack/common";
import {
  LoadingSpinner,
  QueryErrorState,
  usePagination,
  usePaginationSync,
  DateRangeFilter,
  getPresetRange,
  DateRangePreset,
  detectPreset,
  PRESETS,
  ChartCard,
  chartCardChromeClass,
  DataTableFilterBar,
  EMPTY_TABLE_FILTERS,
  type DataTableFilterState,
  SectionCardAction,
  StackedTimeline,
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetBody,
  Badge,
  Button,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Spinner,
  cn,
  statusKindStyles,
  useDateFormatters,
  standaloneLinkClass,
  formatNumber,
  NO_VALUE,
} from "@checkstack/ui";
import { Link } from "react-router";
import { HealthCheckLatencyChart } from "./HealthCheckLatencyChart";
import { HealthCheckSparkline } from "./HealthCheckSparkline";
import { HealthCheckRunsTable, type HealthCheckRunDetailed } from "./HealthCheckRunsTable";
import { runOutcome } from "./run-viewer.logic";
import { runTitle } from "./run-subjects.logic";
import { RunDetailPanel } from "./RunDetailPanel";
import {
  deriveExpectedBand,
  deriveTrend,
  formatBaselineChips,
} from "../auto-charts/baseline.logic";
import { BaselineChipStack } from "../auto-charts/BaselineChips";
import { useHealthCheckData } from "../hooks/useHealthCheckData";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { AggregatedDataBanner } from "./AggregatedDataBanner";
import { HealthCheckDiagramSlot } from "@checkstack/healthcheck-common";
import {
  runSourceControl,
  runSourceFilterInput,
  runStatusControl,
  runStatusFilterInput,
  selectedRunStatus,
} from "./runFilters.logic";
import { HealthStatusPill } from "./HealthStatusPill";
import { isRunStale } from "./run-staleness.logic";
import {
  bucketAvgLatencyMs,
  bucketHealthyPercent,
  bucketsToStacked,
  checkStatusWord,
  statusToKind,
} from "./healthcheckDisplay.logic";
import { Clock } from "lucide-react";

import type {
  StateThresholds,
  HealthCheckStatus,
} from "@checkstack/healthcheck-common";

interface HealthCheckOverviewItem {
  configurationId: string;
  strategyId: string;
  name: string;
  state: HealthCheckStatus;
  intervalSeconds: number;
  lastRunAt?: Date;
  stateThresholds?: StateThresholds;
  recentStatusHistory: HealthCheckStatus[];
  /** A paused check is quiet on purpose, so its last run is never "stale". */
  paused?: boolean;
  /**
   * A retired slice (environment removed, satellite unassigned). Also never
   * "stale": it stopped correctly.
   */
  isOrphaned?: boolean;
  /**
   * The environment this drawer is scoped to. `null` for an env-less row; a
   * concrete string for a per-env row; `undefined` when the overview row was
   * the single-env rollup (no env scoping — query without an env filter).
   * Threaded straight through to every backend query the drawer issues so the
   * history table, the charts, and the stats see only the (check, environment)
   * pair the operator clicked — server-side, no client-side filtering.
   */
  environmentId?: string | null;
}

interface HealthCheckDrawerProps {
  item: HealthCheckOverviewItem;
  systemId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** One number-led stat in the hero status banner. */
const BannerStat: React.FC<{
  value: string;
  label: string;
  /** Full-precision hover title (e.g. the exact datetime behind "2m ago"). */
  title?: string;
  /**
   * Draws attention to a value that undermines the rest of the banner - a
   * "last run" so old that the status beside it is no longer being verified.
   */
  warn?: boolean;
}> = ({ value, label, title, warn = false }) => (
  <div className="text-right" title={title}>
    <span
      className={cn(
        "block text-lg font-bold leading-none tracking-tight tabular-nums",
        warn ? statusKindStyles.degraded.text : "text-foreground",
      )}
    >
      {value}
    </span>
    <span
      className={cn(
        "mt-0.5 block text-xs",
        warn ? statusKindStyles.degraded.text : "text-muted-foreground",
      )}
    >
      {label}
    </span>
  </div>
);


export const HealthCheckDrawer: React.FC<HealthCheckDrawerProps> = ({
  item,
  systemId,
  open,
  onOpenChange,
}) => {
  const formatters = useDateFormatters();
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const satelliteClient = usePluginClient(SatelliteApi);
  // The type's display name, not its raw strategy id (final UX critique L4).
  // `readyData`: a type badge only (no badge while unknown).
  const strategies = readyData(healthCheckClient.getStrategies.useGatedQuery({}));
  const typeLabel = checkTypeLabel({
    strategy: strategies?.find((strategy) => strategy.id === item.strategyId),
    collectorIds: [],
  });

  // A push check has no timer: its runs arrive when the job calls, which can be
  // days apart. Its own missed-call detection records a missed run, so silence
  // is never "stale" here (the check interval means nothing for it).
  const isPushCheck =
    strategies?.find((strategy) => strategy.id === item.strategyId)?.capabilities
      ?.execution === "push";

  // Computed once per render rather than on a timer: the drawer already
  // re-renders on every realtime run signal, which is exactly when staleness
  // can change.
  const runIsStale = !isPushCheck && isRunStale({
    ...(item.lastRunAt ? { lastRunAt: item.lastRunAt } : {}),
    intervalSeconds: item.intervalSeconds,
    ...(item.paused === undefined ? {} : { paused: item.paused }),
    ...(item.isOrphaned === undefined ? {} : { orphaned: item.isOrphaned }),
    now: new Date(),
  });


  // Resolve run.environmentId to a human-readable name in the run-history
  // table. Uses ALL environments (not just those still assigned to the system)
  // so runs for an unassigned environment show its name, not its raw id.
  const {
    environmentLabels,
    isLoading: environmentLabelsLoading,
  } = useEnvironmentLabels();
  const accessApi = useApi(accessApiRef);
  // Detailed run history is a MANAGER surface: global manage, a team grant on
  // THIS configuration, or manage access to THIS system (a system's owning
  // team sees its runs). Gates the run-row click-through and the detail links
  // so users never navigate into a page whose data they cannot fetch.
  const { hasGlobal: hasGlobalManage, canAccess: canManageConfiguration } =
    accessApi.useResourceAccess({
      accessRule: healthCheckAccess.configuration.manage,
      objectType: healthCheckResourceTypes.configuration,
      resourceIds: [item.configurationId],
    });
  const { hasGlobal: hasGlobalSystemManage, canAccess: canManageSystem } =
    accessApi.useResourceAccess({
      accessRule: catalogAccess.system.manage,
      objectType: catalogResourceTypes.system,
      resourceIds: [systemId],
    });
  const canViewDetails =
    hasGlobalManage ||
    canManageConfiguration(item.configurationId) ||
    hasGlobalSystemManage ||
    canManageSystem(systemId);
  const { allowed: canReadSatellites } = accessApi.useAccess(
    satelliteAccess.satellite.read,
  );

  // Fetch satellites for source filter
  // `readyData`: the source filter's options only.
  const satellitesData = readyData(
    satelliteClient.listSatellites.useGatedQuery({}, { enabled: canReadSatellites }),
  );
  const satellites = satellitesData?.satellites ?? [];

  const pagination = usePagination({ defaultLimit: 10 });
  const { setPage } = pagination;
  // Date range state
  const [dateRange, setDateRange] = useState(() =>
    getPresetRange(DateRangePreset.Last24Hours),
  );
  const [isRollingPreset, setIsRollingPreset] = useState(true);
  // Source (charts + runs) and run status, both applied server-side. Held in
  // COMPONENT state rather than the URL: the drawer is a transient sheet over a
  // system's detail page, its open state is not addressable, and writing its
  // filters into that page's query string would leave parameters behind with no
  // visible control once the sheet closes.
  const [runFilters, setRunFilters] =
    useState<DataTableFilterState>(EMPTY_TABLE_FILTERS);
  const sourceFilter = runSourceFilterInput({ filters: runFilters });
  const runsStatusFilter = selectedRunStatus({ filters: runFilters });
  const runsStatusInput = runStatusFilterInput({ filters: runFilters });

  const activePreset = detectPreset(dateRange);
  const activePresetLabel = PRESETS.find((p) => p.id === activePreset)?.shortLabel ?? "Custom";

  const activeSourceName = sourceFilter === "local"
    ? "Local"
    : sourceFilter
      ? satellites.find(s => s.id === sourceFilter)?.name ?? "Unknown"
      : "All";

  const handleDateRangeChange = useCallback(
    (newRange: { startDate: Date; endDate: Date }) => {
      setDateRange(newRange);
      const isNearNow =
        Math.abs(newRange.endDate.getTime() - Date.now()) < 60_000;
      setIsRollingPreset(isNearNow);
      setPendingCustomRange(undefined);
      setPage(1);
    },
    [setPage],
  );

  const [pendingCustomRange, setPendingCustomRange] = useState<
    { startDate: Date; endDate: Date } | undefined
  >();

  const handleCustomDateChange = useCallback(
    (newRange: { startDate: Date; endDate: Date }) => {
      setPendingCustomRange(newRange);
    },
    [],
  );

  const handleApplyCustomRange = useCallback(() => {
    if (pendingCustomRange) {
      setDateRange(pendingCustomRange);
      setIsRollingPreset(false);
      setPendingCustomRange(undefined);
      setPage(1);
    }
  }, [pendingCustomRange, setPage]);

  // Chart data hook
  const {
    context: chartContext,
    loading: chartLoading,
    isFetching: chartFetching,
    bucketIntervalSeconds,
    error: chartError,
    refetch: refetchChart,
  } = useHealthCheckData({
    systemId,
    configurationId: item.configurationId,
    strategyId: item.strategyId,
    dateRange,
    sourceFilter,
    environmentId: item.environmentId,
    isRollingPreset,
    onDateRangeRefresh: (newEndDate) => {
      setDateRange((prev) => ({ ...prev, endDate: newEndDate }));
    },
  });

  const anomalyClient = usePluginClient(AnomalyApi);
  // `readyData`: the Expected band is an overlay; charts render without it.
  const baselinesRead = anomalyClient.getAnomalyBaselines.useGatedQuery(
    // Server-side env scoping: thread the drawer's `item.environmentId`
    // through so baselines resolve to the clicked env only. `undefined`
    // (single-env rollup row) returns all envs; `null` → env-less slice; a
    // string → that env. Mirrors `getHistory`'s env filter above.
    { systemId, configurationId: item.configurationId, environmentId: item.environmentId },
    { enabled: !!systemId && !!item.configurationId }
  );
  const baselines = useMemo(() => readyData(baselinesRead) ?? [], [baselinesRead]);

  // Pagination for history table
  // Who may open a run also reads in its row why it failed; everybody else
  // gets the public history, which carries the status alone.
  const historyInput = {
    systemId,
    configurationId: item.configurationId,
    limit: pagination.limit,
    offset: pagination.offset,
    startDate: dateRange.startDate,
    sourceFilter,
    statusFilter: runsStatusInput,
    // Server-side env filter: when the clicked overview row was env-scoped,
    // the run-history table shows only that env's runs; `null` selects the
    // env-less slice; `undefined` (single-env rollup row) queries all runs.
    environmentId: item.environmentId,
    sortOrder: "desc" as const,
  };
  // Both reads go through `historyRead` below, which shows its error.
  // false-all-clear-safe: historyRead renders QueryErrorState
  const publicHistory = healthCheckClient.getHistory.useGatedQuery(historyInput, {
    enabled: !canViewDetails,
  });
  // false-all-clear-safe: historyRead renders QueryErrorState
  const detailedHistory = healthCheckClient.getDetailedHistory.useGatedQuery(historyInput, {
    enabled: canViewDetails,
  });
  const historyRead = canViewDetails ? detailedHistory : publicHistory;

  const historyData = readyData(historyRead);
  const historyLoading = historyRead.state === "loading";
  usePaginationSync(pagination, historyData?.total);

  // The runs table keeps the previous page rendered during refetches itself
  // (useKeptPrevious inside HealthCheckRunsTable).
  const runs: HealthCheckRunDetailed[] = historyData?.runs ?? [];

  // Selected run for the nested detail sheet.
  const [detailRunId, setDetailRunId] = useState<string | undefined>();

  const detailRun = runs.find((run) => run.id === detailRunId);
  const detailTitle = detailRun
    ? runTitle({
        checkName: item.name,
        verdict: runOutcome(detailRun).verdict,
        at: formatters.dateTime(detailRun.timestamp),
      })
    : item.name;

  const chartBuckets = chartContext?.buckets ?? [];
  const healthyPercent = bucketHealthyPercent({ buckets: chartBuckets });
  const avgLatency = bucketAvgLatencyMs({ buckets: chartBuckets });

  // Expected/Trend chips for the latency card header (shared derivation with
  // the auto-chart tiles — see auto-charts/baseline.logic).
  const latencyBaseline = baselines.find((b) => b.fieldPath === "latencyMs");
  const latencyChips = formatBaselineChips({
    band: deriveExpectedBand({
      baseline: latencyBaseline,
      buckets: chartBuckets,
    }),
    trend: deriveTrend({ baseline: latencyBaseline }),
    unit: "ms",
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent size="lg">
        <SheetHeader>
          <div className="flex items-center justify-between pr-8 gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <SheetTitle className="truncate">{item.name}</SheetTitle>
              {typeLabel && (
                <Badge variant="secondary" className="hidden sm:inline-flex shrink-0">
                  {typeLabel}
                </Badge>
              )}
            </div>
            {canViewDetails && (
              <Link
                to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                  systemId,
                  configId: item.configurationId,
                })}
                className={cn(standaloneLinkClass, "text-sm flex items-center gap-1 shrink-0")}
              >
                <span className="hidden sm:inline">Open full detail</span>
                <span className="sm:hidden">Details</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            )}
          </div>
          <SheetDescription className="sr-only">
            Health check details for {item.name}
          </SheetDescription>
        </SheetHeader>

        <SheetBody className="space-y-6">
          {/* Zone 1 — Hero status banner */}
          <div
            className={cn(
              chartCardChromeClass(),
              "space-y-3 p-[var(--d-pad)]",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <HealthStatusPill
                status={statusToKind({ status: item.state })}
                label={checkStatusWord({ status: item.state })}
              />
              <div className="flex flex-wrap items-end justify-end gap-x-5 gap-y-2">
                <BannerStat
                  value={healthyPercent === null ? NO_VALUE : `${healthyPercent}%`}
                  label="passed"
                />
                <BannerStat
                  value={avgLatency === null ? NO_VALUE : `${formatNumber(avgLatency)} ms`}
                  label="avg latency"
                />
                <BannerStat
                  value={scheduleLabel({ intervalSeconds: item.intervalSeconds })}
                  label="schedule"
                />
                {/* A check that has gone quiet is showing a status nobody is
                    verifying anymore, so the age is warned rather than stated
                    flatly - otherwise a dead probe reads like a passing one. */}
                <BannerStat
                  value={
                    item.lastRunAt
                      ? formatters.relative(item.lastRunAt)
                      : "Never"
                  }
                  label={runIsStale ? "last run (stale)" : "last run"}
                  warn={runIsStale}
                  title={
                    item.lastRunAt
                      ? formatters.dateTimeSeconds(item.lastRunAt)
                      : undefined
                  }
                />
              </div>
            </div>
            <HealthCheckSparkline
              runs={item.recentStatusHistory.map((status) => ({ status }))}
              className="w-full"
            />
          </div>

          {/* Zone 2 — Timeline Charts */}
          <div className="space-y-6">
            {/* Filters */}
            <Accordion mode="optional" className="w-full">
              <AccordionItem value="filters" className="border-none">
                <AccordionTrigger className="py-2 text-sm text-muted-foreground hover:no-underline hover:text-foreground">
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-medium mr-1 text-foreground">Filters</span>
                    <div className="flex items-center gap-1.5 bg-muted/50 text-muted-foreground px-2 py-0.5 rounded-md border border-border/50">
                      <Clock className="h-3.5 w-3.5" />
                      {activePresetLabel}
                    </div>
                    {canReadSatellites && satellites.length > 0 && (
                      <div className="flex items-center gap-1.5 bg-muted/50 text-muted-foreground px-2 py-0.5 rounded-md border border-border/50">
                        {sourceFilter && sourceFilter !== "local" ? (
                          <SatelliteIcon className="h-3.5 w-3.5 text-status-degraded-text" />
                        ) : (
                          <Server className="h-3.5 w-3.5" />
                        )}
                        {activeSourceName}
                      </div>
                    )}
                  </div>
                </AccordionTrigger>
                <AccordionContent>
                  <div className="flex flex-col gap-4 pt-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      <DateRangeFilter
                        value={pendingCustomRange ?? dateRange}
                        onValueChange={handleDateRangeChange}
                        onCustomValueChange={handleCustomDateChange}
                        disabled={chartFetching}
                      />
                      {pendingCustomRange && (
                        <Button
                          size="sm"
                          onClick={handleApplyCustomRange}
                          disabled={
                            chartFetching ||
                            pendingCustomRange.startDate >= pendingCustomRange.endDate
                          }
                        >
                          Apply
                        </Button>
                      )}
                      {chartFetching && (
                        <Spinner
                          size="sm"
                          className="text-muted-foreground ml-2"
                        />
                      )}
                    </div>

                    {/* Source stays HERE, not in the runs table: it scopes the
                        CHARTS as well as the runs (both queries take
                        `sourceFilter`), so it belongs beside the date range,
                        which scopes the same two. The status control, which
                        narrows only the runs, lives in that table's own bar. */}
                    {canReadSatellites && satellites.length > 0 && (
                      <DataTableFilterBar
                        filters={runFilters}
                        onFiltersChange={(next) => {
                          setRunFilters(next);
                          setPage(1);
                        }}
                        facets={[runSourceControl({ satellites })]}
                        noun={{ singular: "run", plural: "runs" }}
                        searchable={false}
                      />
                    )}
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            {/* Charts */}
            {chartLoading ? (
              <LoadingSpinner />
            ) : chartError ? (
              <QueryErrorState
                error={chartError}
                onRetry={refetchChart}
                resource="chart data"
              />
            ) : chartContext && chartContext.buckets.length > 0 ? (
              <div className="space-y-4">
                {bucketIntervalSeconds && (
                  <AggregatedDataBanner
                    bucketIntervalSeconds={bucketIntervalSeconds}
                    checkIntervalSeconds={item.intervalSeconds}
                  />
                )}
                <ChartCard
                  title="Status timeline"
                  heroValue={
                    healthyPercent === null ? NO_VALUE : `${healthyPercent}%`
                  }
                >
                  <StackedTimeline
                    unit="run"
                    buckets={bucketsToStacked({
                      buckets: chartContext.buckets,
                    })}
                    height={96}
                    ariaLabel="Run status distribution over the selected window"
                  />
                </ChartCard>
                <ChartCard
                  title="Average run time"
                  heroValue={avgLatency === null ? NO_VALUE : `${formatNumber(avgLatency)} ms`}
                  actions={<BaselineChipStack chips={latencyChips} />}
                >
                  <HealthCheckLatencyChart
                    context={chartContext}
                    height={120}
                    showAverage={false}
                    baselines={baselines}
                  />
                </ChartCard>
                <ExtensionSlot
                  slot={HealthCheckDiagramSlot}
                  context={chartContext}
                />
              </div>
            ) : (
              <div className="text-center text-muted-foreground py-4 text-sm">
                No chart data available
              </div>
            )}
          </div>

          {/* Zone 3: recent runs. A failed read is an error, never "No runs". */}
          {historyRead.state === "error" && (
            <QueryErrorState
              error={historyRead.error}
              onRetry={() => void historyRead.refetch()}
              resource="runs"
            />
          )}
          {historyRead.state !== "error" && (
            <div className="space-y-3">
              <div className="flex items-center gap-4">
                <div className="flex-1 h-px bg-border" />
                <span className="text-sm text-muted-foreground flex items-center gap-2">
                  Recent runs
                  {historyLoading && (
                    <Spinner size="sm" className="h-3 w-3" />
                  )}
                </span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <HealthCheckRunsTable
                runs={runs}
                filters={runFilters}
                onFiltersChange={(next) => {
                  setRunFilters(next);
                  // A different filter means a different list; page 7 of the
                  // old one is not where the operator wants to land.
                  pagination.setPage(1);
                }}
                onClearFilters={() => {
                  setRunFilters(EMPTY_TABLE_FILTERS);
                  pagination.setPage(1);
                }}
                facets={[runStatusControl]}
                loading={historyLoading || environmentLabelsLoading}
                filtered={runsStatusFilter !== undefined || sourceFilter !== undefined}
                ranged
                environmentLabels={environmentLabels}
                pagination={pagination}
                selectedRunId={detailRunId}
                onRowSelect={
                  canViewDetails ? (run) => setDetailRunId(run.id) : undefined
                }
              />
              <div className="text-center">
                {canViewDetails && (
                  <SectionCardAction
                    to={resolveRoute(healthcheckRoutes.routes.historyDetail, {
                      systemId,
                      configId: item.configurationId,
                    })}
                  >
                    View all runs
                  </SectionCardAction>
                )}
              </div>
            </div>
          )}
        </SheetBody>
      </SheetContent>

      {/* Nested run-detail sheet: keeps the operator's drawer context (filters,
          scroll) instead of ejecting to the full history page. */}
      <Sheet
        open={detailRunId !== undefined}
        onOpenChange={(open) => {
          if (!open) setDetailRunId(undefined);
        }}
      >
        <SheetContent size="lg">
          <SheetHeader>
            <div className="flex items-center justify-between gap-4 pr-8">
              <SheetTitle>{detailTitle}</SheetTitle>
              {detailRunId && (
                <Link
                  to={resolveRoute(healthcheckRoutes.routes.historyRun, {
                    systemId,
                    configId: item.configurationId,
                    runId: detailRunId,
                  })}
                  className={cn(standaloneLinkClass, "flex shrink-0 items-center gap-1 text-sm")}
                >
                  Open in full history
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              )}
            </div>
            <SheetDescription className="sr-only">
              Details for the selected health check run.
            </SheetDescription>
          </SheetHeader>
          <SheetBody>
            {detailRunId && (
              <RunDetailPanel
                runId={detailRunId}
                strategyId={item.strategyId}
              />
            )}
          </SheetBody>
        </SheetContent>
      </Sheet>
    </Sheet>
  );
};
