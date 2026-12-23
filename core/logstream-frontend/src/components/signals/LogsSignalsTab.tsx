import { useEffect, useMemo, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  Button,
  ChartCard,
  Panel,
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
import { NoStreamsState, SignalsScopeNotice } from "@checkstack/telemetry-frontend";
import { countLabel } from "@checkstack/common";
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
import { useCanCreatePatternAlert } from "../../hooks/usePatternAlertAccess";
import { PatternTemplate } from "../PatternTemplate";

const PAGE_LIMIT = 100;
const TOP_PATTERNS = 10;

type PatternRow = { pattern: LogPattern; share: number };

/**
 * Filter choices: every readable log stream and system. They load lazily: the
 * stream list only while the user picks a stream (chips and table cells take
 * names from the streams the reads covered), the system list while picking
 * one or when the URL already holds one (its chip needs the name). The default
 * view loads neither list. Picker options only: an unread list offers no
 * choices, it never renders an empty state.
 */
function useFilterOptionLists({
  filters,
  pickerKey,
}: {
  filters: SignalsExplorerTabContext["filters"];
  pickerKey: SignalsExplorerTabContext["pickerKey"];
}) {
  const client = usePluginClient(LogstreamApi);
  const catalogClient = usePluginClient(CatalogApi);
  const streams = client.listStreams.useGatedQuery(undefined, {
    enabled: pickerKey === "stream",
  });
  const systems = catalogClient.listSystems.useGatedQuery(
    {},
    {
      enabled: needsFilterOptions({
        filters,
        pickerKey,
        filterKey: "system",
      }),
    },
  );
  return { streamList: readyData(streams), systemList: readyData(systems) };
}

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
  // One verdict for the whole tab (never per row): may the caller create a
  // health check AND manage at least one system to attach it to?
  const canCreateAlert = useCanCreatePatternAlert();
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

  const buckets = client.getSeverityBucketsAcrossStreams.useGatedQuery(
    { ...scope, from: new Date(from), to: new Date(to) },
    { placeholderData: (previous) => previous },
  );
  const patterns = client.listPatternsAcrossStreams.useGatedQuery(
    { ...scope, limit: TOP_PATTERNS },
    { placeholderData: (previous) => previous },
  );
  const search = client.searchEventsAcrossStreams.useGatedQuery(searchInput, {
    placeholderData: (previous) => previous,
  });
  const searchData = readyData(search);
  const patternsData = readyData(patterns);

  const { streamList, systemList } = useFilterOptionLists({
    filters,
    pickerKey,
  });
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
        covered: searchData?.streams,
      }),
      system: (systemList?.systems ?? []).map((system) => ({
        value: system.id,
        label: system.name,
      })),
      pattern: (patternsData?.patterns ?? []).map((pattern) => ({
        value: pattern.id,
        label: pattern.template,
      })),
    }),
    [listedStreams, searchData, systemList, patternsData],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);

  const coveredStreamIds = useMemo(
    () => (searchData?.streams ?? []).map((stream) => stream.id),
    [searchData],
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
        current: searchData?.events ?? [],
        incoming: olderPages,
      }),
    [searchData, olderPages],
  );
  const cursor =
    olderPages.length > 0 ? olderCursor : (searchData?.nextCursor ?? null);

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

  const bucketsData = readyData(buckets);
  const stacked = useMemo(
    () =>
      bucketsData
        ? toStackedBuckets({
            points: bucketsData.points,
            grain: bucketsData.grain,
          })
        : [],
    [bucketsData],
  );
  const patternRows = useMemo(
    () =>
      topPatternRows({
        patterns: patternsData?.patterns ?? [],
        limit: TOP_PATTERNS,
      }),
    [patternsData],
  );
  const patternTemplates = useMemo(
    () =>
      new Map(
        (patternsData?.patterns ?? []).map((pattern) => [
          pattern.id,
          pattern.template,
        ]),
      ),
    [patternsData],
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
        <Button
          variant="link"
          size="inline"
          className="min-w-0 text-left text-foreground"
          onClick={() => setFilters({ pattern: row.pattern.id })}
        >
          <PatternTemplate template={row.pattern.template} />
        </Button>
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
          {streamNames.get(row.pattern.streamId) ?? "Unknown stream"}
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
    ? (patternsData?.patterns ?? []).find(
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

  // A caller who may not search logs gets no tab body at all.
  if (search.state === "denied") return null;
  if (search.state === "error") {
    return (
      <QueryErrorState
        error={search.error}
        resource="logs"
        onRetry={() => void search.refetch()}
      />
    );
  }

  // No stream in scope at all: one honest empty state, not "widen the range".
  if (searchData && searchData.streams.length === 0) {
    return <NoStreamsState kind="log" />;
  }

  return (
    <div className="space-y-4">
      {searchData && <SignalsScopeNotice scope={searchData} />}

      <ChartCard title="Lines over time">
        {buckets.state === "loading" ? (
          <Skeleton variant="chart" />
        ) : buckets.state === "error" ? (
          <QueryErrorState
            error={buckets.error}
            resource="log volume"
            onRetry={() => void buckets.refetch()}
          />
        ) : buckets.state === "ready" ? stacked.length === 0 ? (
          <EmptyState
            title={
              buckets.scope === "visible"
                ? "No log volume you can see in this range"
                : "No log volume in this range"
            }
            description="Widen the time range or loosen a filter."
            footprint="chart"
          />
        ) : (
          <StackedTimeline
            unit="line"
            buckets={stacked}
            ariaLabel="Log lines over time by severity"
            toneLabels={SEVERITY_STACK_LABELS}
            height={140}
          />
        ) : null}
      </ChartCard>

      {patterns.state === "error" && !filters.pattern && (
        <p className="text-sm text-muted-foreground">
          Top patterns could not be loaded.
        </p>
      )}
      {patternRows.length > 0 && !filters.pattern && (
        <section aria-label="Top patterns" className="space-y-2">
          <h2 className="text-sm font-bold text-foreground">Top patterns</h2>
          <DataTable
            noun={{ singular: "pattern", plural: "patterns" }}
            data={patternRows}
            columns={patternColumns}
            getRowId={(row) => row.pattern.id}
            renderMobileCard={(row) => (
              <Panel>
                <Button
                  variant="link"
                  size="inline"
                  className="block w-full text-left text-foreground"
                  onClick={() => setFilters({ pattern: row.pattern.id })}
                >
                  <PatternTemplate template={row.pattern.template} />
                </Button>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <StatusBadge
                    status={logSeverityToKind({ band: row.pattern.band })}
                    label={severityBandLabel(row.pattern.band)}
                  />
                  <span>
                    {streamNames.get(row.pattern.streamId) ?? "Unknown stream"}
                  </span>
                  <span className="numeric">
                    {countLabel({ count: row.pattern.totalCount, singular: "line" })}
                  </span>
                  {canCreateAlert && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setAlertPattern(row.pattern)}
                    >
                      <BellPlus className="h-4 w-4" />
                      Alert
                    </Button>
                  )}
                </div>
              </Panel>
            )}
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
          {search.state === "ready" ? events.length === 0 ? (
            <EmptyState
              icon={<ScrollText className="h-8 w-8" />}
              title={
                search.scope === "visible"
                  ? "No matching logs you can see"
                  : "No matching logs"
              }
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
                  className="h-[60dvh]"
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
          ) : (
            <div className="space-y-2" aria-busy="true">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          )}
        </section>
        {selectedPattern && (
          <LinkedToPatternPanel
            pattern={selectedPattern}
            streamName={
              streamNames.get(selectedPattern.streamId) ??
              "Unknown stream"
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
            ? (streamNames.get(alertPattern.streamId) ?? "Unknown stream")
            : ""
        }
        onClose={() => setAlertPattern(null)}
      />
    </div>
  );
}
