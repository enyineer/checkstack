import { useEffect, useMemo, useState } from "react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import {
  Button,
  ChartCard,
  DataTable,
  EmptyState,
  QueryErrorState,
  Skeleton,
  StackedTimeline,
  StatusBadge,
  VirtualList,
  cn,
  formatNumber,
  type DataTableColumn,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  logSeverityToKind,
  LogstreamApi,
  type EventCursor,
  type LogEvent,
  type LogPattern,
} from "@checkstack/logstream-common";
import {
  filterStreamsByEnvironment,
  mergeStreamOptions,
  needsFilterOptions,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
} from "@checkstack/telemetry-common";
import { SignalsScopeNotice } from "@checkstack/telemetry-frontend";
import { BellPlus, ScrollText } from "lucide-react";
import { mergeOlderEvents } from "../../lib/explore-filters";
import {
  SEVERITY_STACK_LABELS,
  toStackedBuckets,
} from "../../lib/severity-buckets";
import { severityBandLabel } from "../../lib/severity-tone";
import {
  logsOpenAsQueryHref,
  pickSampleTraceLine,
  toLogSearchInput,
  toStreamScope,
  topPatternRows,
} from "../../lib/signals-tab.logic";
import { LogEventRow } from "../LogEventRow";
import { LinkedToPatternPanel } from "./LinkedToPatternPanel";
import { CreatePatternAlertDialog } from "./CreatePatternAlertDialog";
import { PatternTemplate } from "../PatternTemplate";

const PAGE_LIMIT = 100;
const TOP_PATTERNS = 10;

type PatternRow = { pattern: LogPattern; share: number };

/**
 * Logs tab of the Signals explorer: line volume by severity, the top patterns
 * and the matching lines, across every log stream in scope.
 */
export function LogsSignalsTab({
  filters,
  setFilters,
  environmentId,
  from,
  to,
  pickerKey,
  reportFilterOptions,
  setOpenAsQuery,
  buildHref,
}: SignalsExplorerTabContext) {
  const client = usePluginClient(LogstreamApi);
  const catalogClient = usePluginClient(CatalogApi);
  // One coarse verdict for the whole tab (never per row): may the caller create
  // a health check at all? The dialog narrows to systems they can manage.
  const { allowed: canCreateAlert } = useApi(accessApiRef).useSurfaceAccess(
    HealthCheckApi.contract.createConfiguration,
  );
  const [alertPattern, setAlertPattern] = useState<LogPattern | null>(null);

  const scope = useMemo(() => toStreamScope({ filters, environmentId }),
    [filters, environmentId],);
  const searchInput = useMemo(
    () => toLogSearchInput({
        filters,
        environmentId,
        from,
        to,
        limit: PAGE_LIMIT,
      }),
    [filters, environmentId, from, to],
  );

  const buckets = client.getSeverityBucketsAcrossStreams.useQuery(
    { ...scope, from: new Date(from), to: new Date(to) },
    { placeholderData: (previous) => previous },
  );
  const patterns = client.listPatternsAcrossStreams.useQuery(
    { ...scope, limit: TOP_PATTERNS },
    { placeholderData: (previous) => previous },
  );
  const search = client.searchEventsAcrossStreams.useQuery(searchInput, {
    placeholderData: (previous) => previous,
  });

  // Filter choices: every readable log stream and system.
  // Choices load lazily: the stream list only while the user picks a stream
  // (chips and table cells take names from the streams the reads covered),
  // the system list while picking one or when the URL already holds one (its
  // chip needs the name). The default view loads neither list.
  const { data: streamList } = client.listStreams.useQuery(undefined, {
    enabled: pickerKey === "stream",
  });
  const { data: systemList } = catalogClient.getSystems.useQuery(
    {},
    {
      enabled: needsFilterOptions({
        filters,
        pickerKey,
        filterKey: "system",
      }),
    },
  );
  // The stream picker offers the streams of the selected environment plus
  // the streams with no environment.
  const listedStreams = useMemo(
    () =>
      streamList
        ? filterStreamsByEnvironment({
            streams: streamList.streams,
            environmentId,
          })
        : undefined,
    [streamList, environmentId],
  );
  const options = useMemo<SignalsFilterOptions>(
    () => ({
      stream: mergeStreamOptions({
        listed: listedStreams,
        covered: search.data?.streams,
      }),
      system: (systemList?.systems ?? []).map((system) => ({
        value: system.id,
        label: system.name,
      })),
      pattern: (patterns.data?.patterns ?? []).map((pattern) => ({
        value: pattern.id,
        label: pattern.template,
      })),
    }),
    [listedStreams, search.data, systemList, patterns.data],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);

  const coveredStreamIds = useMemo(
    () => (search.data?.streams ?? []).map((stream) => stream.id),
    [search.data],
  );
  useEffect(() => {
    const href = logsOpenAsQueryHref({ filters, coveredStreamIds });
    setOpenAsQuery(href ? { href } : undefined);
  }, [filters, coveredStreamIds, setOpenAsQuery]);

  // Older pages, reset whenever the query changes.
  const [olderPages, setOlderPages] = useState<LogEvent[]>([]);
  const [olderCursor, setOlderCursor] = useState<EventCursor | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  useEffect(() => {
    setOlderPages([]);
    setOlderCursor(null);
    setExpandedId(null);
  }, [searchInput]);

  const events = useMemo(
    () =>
      mergeOlderEvents({
        current: search.data?.events ?? [],
        incoming: olderPages,
      }),
    [search.data, olderPages],
  );
  const cursor =
    olderPages.length > 0 ? olderCursor : (search.data?.nextCursor ?? null);

  const loadOlder = async () => {
    if (loadingOlder || !cursor) return;
    setLoadingOlder(true);
    try {
      const page = await client.searchEventsAcrossStreams.call({
        ...searchInput,
        cursor,
      });
      setOlderPages((previous) =>
        mergeOlderEvents({ current: previous, incoming: page.events }),
      );
      setOlderCursor(page.nextCursor);
    } finally {
      setLoadingOlder(false);
    }
  };

  const stacked = useMemo(
    () =>
      buckets.data
        ? toStackedBuckets({
            points: buckets.data.points,
            grain: buckets.data.grain,
          })
        : [],
    [buckets.data],
  );
  const patternRows = useMemo(
    () =>
      topPatternRows({
        patterns: patterns.data?.patterns ?? [],
        limit: TOP_PATTERNS,
      }),
    [patterns.data],
  );
  const patternTemplates = useMemo(
    () =>
      new Map(
        (patterns.data?.patterns ?? []).map((pattern) => [
          pattern.id,
          pattern.template,
        ]),
      ),
    [patterns.data],
  );
  const streamNames = useMemo(
    () => new Map((options.stream ?? []).map((o) => [o.value, o.label])),
    [options.stream],
  );

  const patternColumns: DataTableColumn<PatternRow>[] = [
    {
      id: "pattern",
      header: "Pattern",
      cell: (row) => (
        <button
          type="button"
          className="min-w-0 text-left hover:underline"
          onClick={() => setFilters({ pattern: row.pattern.id })}
        >
          <PatternTemplate template={row.pattern.template} />
        </button>
      ),
    },
    {
      id: "level",
      header: "Level",
      cell: (row) => (
        <StatusBadge
          status={logSeverityToKind({ band: row.pattern.band })}
          label={severityBandLabel(row.pattern.band)}
        />
      ),
    },
    {
      id: "stream",
      header: "Stream",
      cell: (row) => (
        <span className="text-sm text-muted-foreground">
          {streamNames.get(row.pattern.streamId) ?? row.pattern.streamId}
        </span>
      ),
    },
    {
      id: "lines",
      header: "Lines",
      headClassName: "text-right",
      cellClassName: "text-right",
      cell: (row) => (
        <span className="numeric">{formatNumber(row.pattern.totalCount)}</span>
      ),
    },
    ...(canCreateAlert
      ? [
          {
            id: "actions",
            header: "",
            cell: (row: PatternRow) => (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Alert when this pattern appears"
                title="Alert when this pattern appears"
                onClick={() => setAlertPattern(row.pattern)}
              >
                <BellPlus className="h-4 w-4" />
              </Button>
            ),
          } satisfies DataTableColumn<PatternRow>,
        ]
      : []),
  ];

  const selectedPattern = filters.pattern
    ? (patterns.data?.patterns ?? []).find(
        (pattern) => pattern.id === filters.pattern,
      )
    : undefined;
  const sampleLine = useMemo(
    () =>
      filters.pattern
        ? pickSampleTraceLine({ events, patternId: filters.pattern })
        : undefined,
    [events, filters.pattern],
  );

  if (search.isError) {
    return (
      <QueryErrorState
        error={search.error}
        resource="logs"
        onRetry={() => void search.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      {search.data && <SignalsScopeNotice scope={search.data} />}

      <ChartCard title="Lines over time">
        {buckets.isLoading ? (
          <Skeleton variant="chart" />
        ) : stacked.length === 0 ? (
          <EmptyState
            title="No log volume in this range"
            description="Widen the time range or loosen a filter."
            footprint="chart"
          />
        ) : (
          <StackedTimeline
            buckets={stacked}
            ariaLabel="Log lines over time by severity"
            toneLabels={SEVERITY_STACK_LABELS}
            height={140}
          />
        )}
      </ChartCard>

      {patternRows.length > 0 && !filters.pattern && (
        <section aria-label="Top patterns" className="space-y-2">
          <h2 className="text-sm font-bold text-foreground">Top patterns</h2>
          <DataTable
            data={patternRows}
            columns={patternColumns}
            getRowId={(row) => row.pattern.id}
          />
        </section>
      )}

      <div
        className={cn(
          selectedPattern &&
            "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]",
        )}
      >
        <section aria-label="Log lines" className="min-w-0 space-y-2">
          <h2 className="text-sm font-bold text-foreground">Lines</h2>
          {search.isLoading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          ) : events.length === 0 ? (
            <EmptyState
              icon={<ScrollText className="h-8 w-8" />}
              title="No matching logs"
              description="No log lines match these filters in the selected range."
            />
          ) : (
            <>
              <div
                className={cn(
                  "overflow-hidden rounded-md border border-border bg-card",
                  search.isFetching && "opacity-70",
                )}
              >
                <VirtualList
                  items={events}
                  getKey={({ item }) => item.id}
                  estimateSize={({ item }) =>
                    expandedId === item.id ? 240 : 34
                  }
                  className="h-[60vh]"
                  renderItem={({ item }) => (
                    <LogEventRow
                      event={item}
                      expanded={expandedId === item.id}
                      onToggle={() =>
                        setExpandedId((id) => (id === item.id ? null : item.id))
                      }
                      patternTemplate={
                        item.patternId
                          ? patternTemplates.get(item.patternId)
                          : undefined
                      }
                      onFilterPattern={(patternId) =>
                        setFilters({ pattern: patternId })
                      }
                    />
                  )}
                />
              </div>
              <div className="flex justify-center">
                {cursor ? (
                  <Button
                    variant="secondary"
                    onClick={() => void loadOlder()}
                    disabled={loadingOlder}
                  >
                    {loadingOlder ? "Loading..." : "Load older"}
                  </Button>
                ) : (
                  <span className="py-2 text-xs text-muted-foreground">
                    End of results
                  </span>
                )}
              </div>
            </>
          )}
        </section>
        {selectedPattern && (
          <LinkedToPatternPanel
            pattern={selectedPattern}
            streamName={
              streamNames.get(selectedPattern.streamId) ??
              selectedPattern.streamId
            }
            sampleLine={sampleLine}
            buildHref={buildHref}
            onCreateAlert={
              canCreateAlert
                ? () => setAlertPattern(selectedPattern)
                : undefined
            }
          />
        )}
      </div>
      <CreatePatternAlertDialog
        pattern={alertPattern}
        streamName={
          alertPattern
            ? (streamNames.get(alertPattern.streamId) ?? alertPattern.streamId)
            : ""
        }
        onClose={() => setAlertPattern(null)}
      />
    </div>
  );
}
