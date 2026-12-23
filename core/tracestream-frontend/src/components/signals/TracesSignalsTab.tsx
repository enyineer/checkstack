import { countLabel, formatDuration } from "@checkstack/common";
import { useEffect, useMemo, useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  Button,
  ClickableCard,
  DataTable,
  EmptyState,
  QueryErrorState,
  Skeleton,
  StatusBadge,
  DateTimeText,
  type DataTableColumn,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  TracestreamApi,
  type MultiStreamTraceCursor,
  type StreamTraceSummary,
} from "@checkstack/tracestream-common";
import {
  filterStreamsByEnvironment,
  mergeStreamOptions,
  needsFilterOptions,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
} from "@checkstack/telemetry-common";
import { NoStreamsState, SignalsScopeNotice } from "@checkstack/telemetry-frontend";
import { Waypoints } from "lucide-react";
import {
  selectedTrace,
  toTraceSearchInput,
  toTraceStreamScope,
  tracesOpenAsQueryHref,
} from "../../lib/signals-tab.logic";
import { TraceView } from "../TraceView";

const PAGE_LIMIT = 50;

/** De-duplicate pages by (stream, trace) while keeping order. */
function mergeTraces(
  current: readonly StreamTraceSummary[],
  incoming: readonly StreamTraceSummary[],
): StreamTraceSummary[] {
  const seen = new Set(current.map((t) => `${t.streamId}:${t.traceId}`));
  return [
    ...current,
    ...incoming.filter((t) => !seen.has(`${t.streamId}:${t.traceId}`)),
  ];
}

/**
 * The reads behind the filter pickers. Options only (they never feed the
 * results' empty state): an unloaded list offers no options.
 *
 * Choices load lazily: the stream list only while the user picks a stream
 * (chips and table cells take names from the streams the reads covered), the
 * system list while picking one or when the URL already holds one (its chip
 * needs the name). The default view loads neither list.
 */
function useFilterOptionReads({
  scope,
  filters,
  pickerKey,
}: {
  scope: ReturnType<typeof toTraceStreamScope>;
  filters: SignalsExplorerTabContext["filters"];
  pickerKey: SignalsExplorerTabContext["pickerKey"];
}) {
  const client = usePluginClient(TracestreamApi);
  const catalogClient = usePluginClient(CatalogApi);
  const services = client.listServicesAcrossStreams.useGatedQuery(scope, {
    placeholderData: (previous) => previous,
  });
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
  return {
    streamList: readyData(streams),
    systemList: readyData(systems),
    servicesData: readyData(services),
  };
}

/**
 * Traces tab of the Signals explorer: the traces of every trace stream in
 * scope, newest first, with the waterfall of the selected one (the `trace`
 * filter) in place of the list.
 */
export function TracesSignalsTab({
  filters,
  setFilters,
  environmentId,
  from,
  to,
  pickerKey,
  reportFilterOptions,
  setOpenAsQuery,
}: SignalsExplorerTabContext) {
  const client = usePluginClient(TracestreamApi);

  const scope = useMemo(() => toTraceStreamScope({ filters, environmentId }),
    [filters, environmentId],);
  const searchInput = useMemo(
    () => toTraceSearchInput({
        filters,
        environmentId,
        from,
        to,
        limit: PAGE_LIMIT,
      }),
    [filters, environmentId, from, to],
  );
  const search = client.searchTracesAcrossStreams.useGatedQuery(searchInput, {
    placeholderData: (previous) => previous,
  });
  const { streamList, systemList, servicesData } = useFilterOptionReads({
    scope,
    filters,
    pickerKey,
  });
  const searchData = readyData(search);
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
      service: (servicesData?.services ?? []).map((service) => ({
        value: service.serviceName,
        label: service.serviceName,
      })),
    }),
    [listedStreams, searchData, systemList, servicesData],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);

  const coveredStreamIds = useMemo(
    () => (searchData?.streams ?? []).map((stream) => stream.id),
    [searchData],
  );
  useEffect(() => {
    const href = tracesOpenAsQueryHref({ filters, coveredStreamIds });
    setOpenAsQuery(href ? { href } : undefined);
  }, [filters, coveredStreamIds, setOpenAsQuery]);

  const [olderPages, setOlderPages] = useState<StreamTraceSummary[]>([]);
  const [olderCursor, setOlderCursor] =
    useState<MultiStreamTraceCursor | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  useEffect(() => {
    setOlderPages([]);
    setOlderCursor(null);
  }, [searchInput]);

  const traces = useMemo(
    () => mergeTraces(searchData?.traces ?? [], olderPages),
    [searchData, olderPages],
  );
  const cursor =
    olderPages.length > 0 ? olderCursor : (searchData?.nextCursor ?? null);
  const loadOlder = async () => {
    if (loadingOlder || !cursor) return;
    setLoadingOlder(true);
    try {
      const page = await client.searchTracesAcrossStreams.call({
        ...searchInput,
        cursor,
      });
      setOlderPages((previous) => mergeTraces(previous, page.traces));
      setOlderCursor(page.nextCursor);
    } finally {
      setLoadingOlder(false);
    }
  };

  const streamNames = useMemo(
    () => new Map((options.stream ?? []).map((o) => [o.value, o.label])),
    [options.stream],
  );
  const open = selectedTrace({ filters, traces });

  const columns: DataTableColumn<StreamTraceSummary>[] = [
    {
      id: "trace",
      header: "Trace",
      truncate: true,
      cell: (row) => (
        <Button
          variant="link"
          size="inline"
          // `block w-full`: `truncate` only clips a block box, so an inline
          // button's text would spill over the Status and Duration cells.
          className="block w-full min-w-0 truncate text-left text-foreground"
          onClick={() => setFilters({ trace: row.traceId })}
        >
          <span className="font-medium text-foreground">
            {row.rootServiceName ?? "unknown service"}
          </span>{" "}
          <span className="text-muted-foreground">
            {row.rootSpanName ?? "unnamed span"}
          </span>
        </Button>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <StatusBadge
          status={row.hasError ? "down" : "up"}
          label={
            row.hasError ? countLabel({ count: row.errorSpanCount, singular: "error" }) : "OK"
          }
          size="sm"
        />
      ),
    },
    {
      id: "duration",
      header: "Duration",
      cell: (row) => (
        <span className="numeric">{formatDuration({ ms: row.durationMs, style: "compact", fractional: true })}</span>
      ),
    },
    {
      id: "spans",
      header: "Spans",
      priority: "low",
      cell: (row) => <span className="numeric">{row.spanCount}</span>,
    },
    {
      id: "stream",
      header: "Stream",
      priority: "low",
      cellClassName: "whitespace-nowrap",
      cell: (row) => (
        <span className="text-sm text-muted-foreground">
          {streamNames.get(row.streamId) ?? "Unknown stream"}
        </span>
      ),
    },
    {
      id: "start",
      header: "Started",
      cell: (row) => (
        <DateTimeText
          value={row.startTs}
          className="text-sm text-muted-foreground"
        />
      ),
    },
  ];

  if (search.state === "denied") return null;
  if (search.state === "error") {
    return (
      <QueryErrorState
        error={search.error}
        resource="traces"
        onRetry={() => void search.refetch()}
      />
    );
  }

  if (open) {
    return (
      <TraceView
        streamId={open.streamId}
        traceId={open.traceId}
        onBack={() => setFilters({ trace: undefined })}
      />
    );
  }

  if (searchData && searchData.streams.length === 0) {
    return <NoStreamsState kind="trace" />;
  }

  return (
    <div className="space-y-4">
      {searchData && <SignalsScopeNotice scope={searchData} />}
      {search.state === "ready" ? (traces.length === 0 ? (
        <EmptyState
          icon={<Waypoints className="h-8 w-8" />}
          title={
            search.scope === "visible"
              ? "No matching traces you can see"
              : "No matching traces"
          }
          description={
            filters.trace
              ? "No trace with this id in the selected range and streams. Widen the time range."
              : "No traces match these filters in the selected range."
          }
        />
      ) : (
        <>
          <DataTable
            noun={{ singular: "trace", plural: "traces" }}
            data={traces}
            columns={columns}
            getRowId={(row) => `${row.streamId}:${row.traceId}`}
            renderMobileCard={(row) => (
              <ClickableCard
                onActivate={() => setFilters({ trace: row.traceId })}
                label={`Open trace ${row.rootServiceName ?? "unknown service"} ${row.rootSpanName ?? "unnamed span"}`}
                className="block w-full rounded-md border border-border bg-card p-3 text-left"
              >
                <span className="block truncate font-medium text-foreground">
                  {row.rootServiceName ?? "unknown service"}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                  {row.rootSpanName ?? "unnamed span"}
                </span>
                <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <StatusBadge
                    status={row.hasError ? "down" : "up"}
                    label={
                      row.hasError
                        ? countLabel({ count: row.errorSpanCount, singular: "error" })
                        : "OK"
                    }
                    size="sm"
                  />
                  <span className="numeric">
                    {formatDuration({ ms: row.durationMs, style: "compact", fractional: true })}
                  </span>
                  <DateTimeText value={row.startTs} />
                </span>
              </ClickableCard>
            )}
          />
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
      )) : (
        <div className="space-y-2" aria-busy="true">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>
      )}
    </div>
  );
}
