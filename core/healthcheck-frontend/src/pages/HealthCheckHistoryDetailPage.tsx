import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  wrapInSuspense,
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
  useBreadcrumbLabel,
} from "@checkstack/frontend-api";
import {
  healthcheckRoutes,
  healthCheckAccess,
  healthCheckResourceTypes,
  HealthCheckApi,
  DEFAULT_RETENTION_CONFIG,
  healthCheckTarget,
} from "@checkstack/healthcheck-common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogSystemTarget,
} from "@checkstack/catalog-common";
import { followRef } from "@checkstack/notification-common";
import { FollowButton } from "@checkstack/notification-frontend";
import { SatelliteApi } from "@checkstack/satellite-common";
import { countLabel, resolveRoute } from "@checkstack/common";
import {
  PageLayout,
  usePagination,
  usePaginationSync,
  useKeptPrevious,
  useIsMobile,
  chartCardChromeClass,
  BackLink,
  Button,
  DataTableFilterBar,
  DateRangeFilter,
  getDefaultDateRange,
  useDataTableFilters,
  EmptyState,
  QueryErrorState,
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SplitPane,
  Pagination,
  cn,
  useDateFormatters,
  type DateRange,
} from "@checkstack/ui";
import { useLocation, useNavigate, useParams } from "react-router";
import { MousePointerClick } from "lucide-react";
import { type HealthCheckRunDetailed } from "../components/HealthCheckRunsTable";
import { RunHistoryList } from "../components/RunHistoryList";
import { useEnvironmentLabels } from "../hooks/useEnvironmentLabels";
import { RunDetailPanel } from "../components/RunDetailPanel";
import { LocationTimeStrip } from "../components/LocationTimeStrip";
import {
  RUN_FACET_ID,
  runFacetIds,
  isSameRange,
  runServerFilterInput,
  runRuleControl,
  runSourceControl,
  runSourceFilterInput,
  runStatusFilterInput,
  runVerdictControl,
} from "../components/runFilters.logic";
import {
  buildLocationStrip,
  ruleFilterOptions,
  runOutcome,
} from "../components/run-viewer.logic";
import {
  buildRunHistoryRows,
  isLastRawPage,
  rawRetentionCutoff,
  shouldQueryAggregates,
} from "../components/runHistoryRows.logic";
import { getAdjacentRun } from "../components/runHistorySelection.logic";
import { runHistoryHeading, runTitle } from "../components/run-subjects.logic";
import { nextRevealStep, type RevealState } from "../components/runReveal.logic";

const HealthCheckHistoryDetailPageContent = () => {
  const {
    systemId,
    configId: configurationId,
    runId,
  } = useParams<{
    systemId: string;
    configId: string;
    runId?: string;
  }>();

  const navigate = useNavigate();
  const healthCheckClient = usePluginClient(HealthCheckApi);
  const satelliteClient = usePluginClient(SatelliteApi);
  const catalogClient = usePluginClient(CatalogApi);
  const accessApi = useApi(accessApiRef);
  const isMobile = useIsMobile();
  // Capability-aware: a team-scoped manager of a health check OR of a system
  // (a system's owning team sees its runs) can open detailed run history too,
  // matching the route guard; the data procs authorize the specific
  // (configuration, system) pair server-side.
  const { allowed: canManage, loading: accessLoading } =
    accessApi.useCanAccessType({
      accessRule: healthCheckAccess.configuration.manage,
      objectType: healthCheckResourceTypes.configuration,
      parentType: catalogResourceTypes.system,
    });

  // Computed once: a fresh default differs by a moment from the one shown.
  const [defaultRange] = useState(getDefaultDateRange);
  const [dateRange, setDateRange] = useState<DateRange>(defaultRange);

  // Status + source are applied by `getDetailedHistory`, so the bar drives the
  // query rather than the list. URL-backed: a link to "this check's failing
  // runs from the EU satellite" reopens filtered.
  const filters = useDataTableFilters({ facetIds: runFacetIds });
  const sourceFilter = runSourceFilterInput({ filters: filters.state });
  const statusFilter = runStatusFilterInput({ filters: filters.state });
  // Transport-vs-rule and the failing rule are applied by the server too, so
  // the total and every page reflect them.
  const { verdictFilter, failingRuleKey } = runServerFilterInput({
    filters: filters.state,
  });
  // `x` marks a run to compare against; `d` toggles the diff.
  const [markedRunId, setMarkedRunId] = useState<string>();
  const [compareEnabled, setCompareEnabled] = useState(true);

  // Pagination state
  const pagination = usePagination({ defaultLimit: 25 });

  // Fetch satellites for the source filter dropdown. Gated on the procedure's
  // own rule (`satellite.read` is not default): a manager without it gets no
  // source filter instead of a failed call.
  const satellitesData = readyData(satelliteClient.listSatellites.useGatedQuery({}));
  const satellites = satellitesData?.satellites ?? [];

  // Environment names for the run rows (per-environment fan-out). Uses ALL
  // environments (not just those still assigned to the system) so a run for an
  // unassigned environment shows its name instead of its raw id.
  const {
    environmentLabels,
    isLoading: environmentLabelsLoading,
  } = useEnvironmentLabels();

  // Fetch configurations to get strategyId
  // `readyData`: the check's name and strategy only (the runs carry the name
  // too, and the detail renders without the strategy's collectors).
  const configurations = readyData(
    healthCheckClient.getConfigurations.useGatedQuery(
      {},
      {
        enabled: !!configurationId,
      },
    ),
  );
  const configuration = configurations?.configurations.find(
    (c) => c.id === configurationId,
  );
  // On this page the check is shown for one system, so the Follow button
  // reports coverage through that system (and its groups) too.
  const followParents = useMemo(
    () => (systemId ? [followRef(catalogSystemTarget, systemId)] : undefined),
    [systemId],
  );

  // Fetch the runs (gated) - newest first for table display
  const runsRead = healthCheckClient.getDetailedHistory.useGatedQuery({
    systemId,
    configurationId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    sourceFilter,
    statusFilter,
    verdictFilter,
    failingRuleKey,
    limit: pagination.limit,
    offset: pagination.offset,
    sortOrder: "desc",
  });

  const data = readyData(runsRead);
  const isLoading = runsRead.state === "loading";
  // Sync total from response
  usePaginationSync(pagination, data?.total);

  // Names, never ids, in the heading and the breadcrumbs (final UX critique
  // H2). The check name also comes with every run, so a system manager who
  // cannot list checks still reads it.
  const system = readyData(
    catalogClient.getSystem.useGatedQuery(
      { systemId: systemId ?? "" },
      { enabled: !!systemId },
    ),
  );
  const checkName = configuration?.name ?? data?.runs[0]?.configurationName;
  const heading = runHistoryHeading({ checkName, systemName: system?.name });
  // Health checks > <check> > Runs on <system> > Run: the page lives under
  // the check (UX re-check N6), so the system is named in the last crumb.
  useBreadcrumbLabel({ routeId: healthcheckRoutes.routes.edit.id, label: checkName });
  useBreadcrumbLabel({
    routeId: healthcheckRoutes.routes.historyDetail.id,
    label: system?.name ? `Runs on ${system.name}` : undefined,
  });

  const pageRuns = useMemo(
    () => (data?.runs ?? []) as HealthCheckRunDetailed[],
    [data],
  );
  const ruleOptions = useMemo(() => ruleFilterOptions(pageRuns), [pageRuns]);
  const strip = useMemo(() => buildLocationStrip({ runs: pageRuns }), [pageRuns]);
  // Keep the previous page rendered (dimmed) while a refetch is in flight.
  const { data: displayRuns, isStale } = useKeptPrevious({
    data: pageRuns,
    isFetching: isLoading,
  });

  // Retention boundary. `getRetentionConfig` is gated on configuration.read,
  // which a system-owning team may not hold even though the history procs
  // authorize them handler-side — fall back to the platform default instead
  // of failing the page.
  const retentionData = readyData(
    healthCheckClient.getRetentionConfig.useGatedQuery(
      { systemId: systemId!, configurationId: configurationId! },
      { enabled: !!systemId && !!configurationId, retry: false },
    ),
  );
  const rawRetentionDays =
    retentionData?.retentionConfig?.rawRetentionDays ??
    DEFAULT_RETENTION_CONFIG.rawRetentionDays;
  const cutoff = rawRetentionCutoff({ rawRetentionDays, now: new Date() });

  // Aggregate buckets for the pre-retention tail of the list (last page only).
  const aggregatesEnabled = shouldQueryAggregates({
    rangeStart: dateRange.startDate,
    cutoff,
    page: pagination.page,
    totalPages: pagination.totalPages,
  });
  // `readyData`: the pre-retention tail is an addition to the raw runs.
  const aggregatedData = readyData(
    healthCheckClient.getDetailedAggregatedHistory.useGatedQuery(
      {
        systemId: systemId!,
        configurationId: configurationId!,
        startDate: dateRange.startDate,
        endDate: cutoff,
        sourceFilter,
        targetPoints: 60,
      },
      { enabled: aggregatesEnabled && !!systemId && !!configurationId },
    ),
  );

  const rows = buildRunHistoryRows({
    runs: displayRuns,
    buckets: aggregatesEnabled ? (aggregatedData?.buckets ?? []) : [],
    cutoff,
    isLastPage: isLastRawPage({
      page: pagination.page,
      totalPages: pagination.totalPages,
    }),
  });

  // Opening or closing a run keeps the query string: the filters live there.
  const { search } = useLocation();
  const selectRun = useCallback(
    (nextRunId: string) => {
      navigate({
        pathname: resolveRoute(healthcheckRoutes.routes.historyRun, {
          systemId: systemId ?? "",
          configId: configurationId ?? "",
          runId: nextRunId,
        }),
        search,
      });
    },
    [navigate, systemId, configurationId, search],
  );

  // Handler to dismiss the highlighted run
  const dismissHighlightedRun = () => {
    navigate(
      {
        pathname: resolveRoute(healthcheckRoutes.routes.historyDetail, {
          systemId: systemId ?? "",
          configId: configurationId ?? "",
        }),
        search,
      },
      { replace: true },
    );
  };

  // A deep link to a run that is not on the shown page (older than the range,
  // or on a later page): widen the range, then binary-search the pages until
  // the run is in the list, where the list scrolls to and highlights it.
  const runOnPage = runId === undefined || pageRuns.some((run) => run.id === runId);
  const revealNeeded = !runOnPage && runsRead.state === "ready";
  const revealTarget =
    readyData(
      healthCheckClient.getRunById.useGatedQuery(
        { runId: runId ?? "" },
        { enabled: revealNeeded },
      ),
    ) ?? undefined;
  const formatters = useDateFormatters();
  const selectedRun = pageRuns.find((run) => run.id === runId) ?? revealTarget;
  const selectedTitle = selectedRun
    ? runTitle({
        checkName,
        verdict: runOutcome(selectedRun).verdict,
        at: formatters.dateTime(selectedRun.timestamp),
      })
    : undefined;
  useBreadcrumbLabel({ routeId: healthcheckRoutes.routes.historyRun.id, label: selectedTitle });
  const revealRef = useRef<{ runId: string; state: RevealState | undefined } | undefined>(undefined);
  useEffect(() => {
    if (!revealNeeded || runId === undefined || revealTarget === undefined) return;
    const tracked =
      revealRef.current?.runId === runId ? revealRef.current : { runId, state: undefined };
    const step = nextRevealStep({
      targetTime: new Date(revealTarget.timestamp).getTime(),
      rangeStart: dateRange.startDate.getTime(),
      page: pagination.page,
      totalPages: pagination.totalPages,
      pageTimes: pageRuns.map((run) => new Date(run.timestamp).getTime()),
      state: tracked.state,
    });
    if (step.kind === "widen") {
      revealRef.current = { runId, state: undefined };
      setDateRange((range) => ({ ...range, startDate: step.startDate }));
      pagination.setPage(1);
    } else if (step.kind === "goto") {
      revealRef.current = { runId, state: step.state };
      pagination.setPage(step.page);
    }
  }, [revealNeeded, runId, revealTarget, dateRange.startDate, pagination, pageRuns]);

  // Prev/next: adjacent run on this page, or flip the page and select that
  // page's first/last run once it arrives.
  const pendingSelectRef = useRef<"first" | "last" | undefined>(undefined);
  const runIds = pageRuns.map((run) => run.id);

  useEffect(() => {
    const pending = pendingSelectRef.current;
    if (pending === undefined || isLoading || pageRuns.length === 0) return;
    pendingSelectRef.current = undefined;
    const target = pending === "first" ? pageRuns[0] : pageRuns.at(-1);
    if (target !== undefined) selectRun(target.id);
  }, [pageRuns, isLoading, selectRun]);

  const adjacentFor = (direction: "prev" | "next") =>
    runId === undefined
      ? { kind: "none" as const }
      : getAdjacentRun({
          runIds,
          currentRunId: runId,
          direction,
          page: pagination.page,
          totalPages: pagination.totalPages,
        });

  const handleAdjacent = (direction: "prev" | "next") => {
    const result = adjacentFor(direction);
    if (result.kind === "run") {
      selectRun(result.runId);
    } else if (result.kind === "page") {
      pendingSelectRef.current = result.select;
      pagination.setPage(result.page);
    }
  };

  const canPrev = adjacentFor("prev").kind !== "none";
  const canNext = adjacentFor("next").kind !== "none";

  // The date range is a filter too, but it is not part of the facet state, so
  // the page keeps its own Clear button (and the bar renders none) - otherwise
  // a widened range alone would leave nothing to reset it with.
  const hasActiveFilters =
    filters.active ||
    !isSameRange({ a: dateRange, b: defaultRange });

  const clearFilters = () => {
    setDateRange(defaultRange);
    filters.clear();
    pagination.setPage(1);
  };

  // Any filter change lands the operator on page 1: the run they are looking
  // for is unlikely to be on page 7 of a differently-filtered list.
  const applyFilters = (next: typeof filters.state) => {
    filters.setState(next);
    pagination.setPage(1);
  };

  const runSheetRef = useRef<HTMLDivElement>(null);

  const detailPanel = runId ? (
    <RunDetailPanel
      runId={runId}
      strategyId={configuration?.strategyId}
      onDismiss={dismissHighlightedRun}
      loadedRuns={pageRuns}
      {...(markedRunId && markedRunId !== runId ? { compareRunId: markedRunId } : {})}
      compareEnabled={compareEnabled}
      onCompareEnabledChange={setCompareEnabled}
      prevNext={{
        onPrev: canPrev ? () => handleAdjacent("prev") : undefined,
        onNext: canNext ? () => handleAdjacent("next") : undefined,
      }}
    />
  ) : undefined;

  return (
    <PageLayout
      title={heading.title}
      subtitle={heading.subtitle}
      loading={accessLoading}
      loadingKind="detail"
      allowed={canManage}
      actions={
        <div className="flex items-center gap-2">
          {configurationId && (
            <FollowButton
              target={healthCheckTarget}
              resourceKey={configurationId}
              label={checkName ?? "This health check"}
              parents={followParents}
            />
          )}
          {configurationId && (
            <BackLink
              onClick={() =>
                navigate(resolveRoute(healthcheckRoutes.routes.edit, { configId: configurationId }))
              }
            >
              Back to the health check
            </BackLink>
          )}
        </div>
      }
    >
      {/* Filter bar */}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <DateRangeFilter
          value={dateRange}
          onValueChange={(next) => {
            setDateRange(next);
            pagination.setPage(1);
          }}
        />
        <DataTableFilterBar
          filters={filters.state}
          onFiltersChange={applyFilters}
          noun={{ singular: "run", plural: "runs" }}
          facets={[
            runVerdictControl,
            runSourceControl({ satellites }),
            runRuleControl({
              rules: ruleOptions,
              ...(filters.state.facets[RUN_FACET_ID.rule]
                ? { selected: filters.state.facets[RUN_FACET_ID.rule] }
                : {}),
            }),
          ]}
          // Runs are identified by time and outcome, not by a name worth
          // typing, so the two facets are the whole control.
          searchable={false}
        />
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
        {data !== undefined && (
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">
            {countLabel({ count: data.total, singular: "run" })}
          </span>
        )}
      </div>

      <SplitPane
        master={
          <div className="flex h-full flex-col gap-3">
            <LocationTimeStrip
              rows={strip.rows}
              failingLocations={strip.failingLocations}
              selectedRunId={runId}
              onSelectRun={({ runId: nextRunId }) => selectRun(nextRunId)}
            />
            {runsRead.state === "error" ? (
              // A failed read is never shown as "No health check runs found".
              <QueryErrorState
                error={runsRead.error}
                onRetry={() => void runsRead.refetch()}
                resource="runs"
              />
            ) : (
            <RunHistoryList
              rows={rows}
              selectedRunId={runId}
              onSelectRun={({ runId: nextRunId }) => selectRun(nextRunId)}
              onKeyNavigate={({ direction }) => handleAdjacent(direction)}
              markedRunId={markedRunId}
              onToggleMark={({ runId: toggled }) =>
                setMarkedRunId((current) => (current === toggled ? undefined : toggled))
              }
              onToggleDiff={() => setCompareEnabled((value) => !value)}
              loading={isLoading || environmentLabelsLoading}
              isStale={isStale}
              environmentLabels={environmentLabels}
              filtered={hasActiveFilters}
              onClearFilters={clearFilters}
              className="min-h-0 flex-1 max-md:h-[60dvh]"
            />
            )}
            {pagination.totalPages > 1 && (
              <Pagination
                noun={{ singular: "run", plural: "runs" }}
                page={pagination.page}
                totalPages={pagination.totalPages}
                onPageChange={pagination.setPage}
                total={pagination.total}
                limit={pagination.limit}
                onPageSizeChange={pagination.setLimit}
                showTotal
                showPageSize
              />
            )}
          </div>
        }
        detail={
          detailPanel === undefined ? (
            <EmptyState
              icon={<MousePointerClick className="h-10 w-10" />}
              title="Select a run"
              description="Pick a run on the left to see its verdict, the rule that decided it, the response and its timing. Keyboard: J and K move to the next or previous run, X marks a run to compare, D shows the differences."
            />
          ) : (
            <div
              className={cn(
                chartCardChromeClass(),
                "p-[var(--d-pad)]",
              )}
            >
              {detailPanel}
            </div>
          )
        }
      />

      {/* Mobile: the detail opens as a sheet over the list. */}
      {isMobile && (
        <Sheet
          open={!!runId}
          onOpenChange={(open) => {
            if (!open) dismissHighlightedRun();
          }}
        >
          <SheetContent
            ref={runSheetRef}
            size="xl"
            // Focus the sheet itself, not its first control: the close button
            // would otherwise open with a focus ring drawn on it.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              runSheetRef.current?.focus();
            }}
          >
            <SheetHeader>
              <SheetTitle>{selectedTitle ?? "Health check run"}</SheetTitle>
              <SheetDescription className="sr-only">
                Details for the selected health check run.
              </SheetDescription>
            </SheetHeader>
            <SheetBody>
              {runId && (
                <RunDetailPanel
                  runId={runId}
                  strategyId={configuration?.strategyId}
                  loadedRuns={pageRuns}
                  {...(markedRunId && markedRunId !== runId ? { compareRunId: markedRunId } : {})}
                  compareEnabled={compareEnabled}
                  onCompareEnabledChange={setCompareEnabled}
                  prevNext={{
                    onPrev: canPrev ? () => handleAdjacent("prev") : undefined,
                    onNext: canNext ? () => handleAdjacent("next") : undefined,
                  }}
                />
              )}
            </SheetBody>
          </SheetContent>
        </Sheet>
      )}
    </PageLayout>
  );
};

export const HealthCheckHistoryDetailPage = wrapInSuspense(
  HealthCheckHistoryDetailPageContent,
);
