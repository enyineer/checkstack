import { countLabel, formatDuration } from "@checkstack/common";
import { useEffect, useMemo } from "react";
import { readyData, useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import {
  DataTable,
  EmptyState,
  QueryErrorState,
  Skeleton,
  timeColumn,
  type ListColumns,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import {
  TracestreamApi,
  type StreamTraceSummary,
} from "@checkstack/tracestream-common";
import {
  filterStreamsByEnvironment,
  mergeStreamOptions,
  needsFilterOptions,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
} from "@checkstack/telemetry-common";
import {
  LoadOlderFooter,
  NewerItemsButton,
  NoStreamsState,
  SignalsScopeNotice,
  useOlderPages,
} from "@checkstack/telemetry-frontend";
import { Waypoints } from "lucide-react";
import {
  selectedTrace,
  toTraceSearchInput,
  toTraceStreamScope,
  tracesOpenAsQueryHref,
} from "../../lib/signals-tab.logic";
import { TraceView } from "../TraceView";

const PAGE_LIMIT = 50;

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
    keepPrevious: true,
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
    keepPrevious: true,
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

  // What the user chose. The picked range, not its dates: those move on with
  // every refresh and would drop the older pages.
  const { timeRange } = useGlobalScope();
  const newest = useMemo(
    () =>
      searchData && {
        items: searchData.traces,
        nextCursor: searchData.nextCursor,
      },
    [searchData],
  );
  const pages = useOlderPages({
    resetKey: JSON.stringify({
      // Opening a trace writes it to the filters and back.
      filters: { ...filters, trace: undefined },
      environmentId,
      timeRange,
    }),
    newest,
    isCurrent: search.state === "ready" && !search.isPlaceholderData,
    getKey: (trace) => `${trace.streamId}:${trace.traceId}`,
    load: async (cursor) => {
      const page = await client.searchTracesAcrossStreams.call({
        ...searchInput,
        cursor,
      });
      return { items: page.traces, nextCursor: page.nextCursor };
    },
  });
  const streamNames = useMemo(
    () => new Map((options.stream ?? []).map((o) => [o.value, o.label])),
    [options.stream],
  );
  // With a trace in the filters the read looks for that one trace. It can also be
  // on an older page.
  const traces = filters.trace ? (searchData?.traces ?? []) : pages.items;
  const open =
    selectedTrace({ filters, traces: pages.items }) ??
    selectedTrace({ filters, traces });

  const columns: ListColumns<StreamTraceSummary> = {
    name: {
      id: "trace",
      text: (row) =>
        `${row.rootServiceName ?? "unknown service"} ${row.rootSpanName ?? "without a name"}`,
    },
    status: {
      value: (row) => ({
        status: row.hasError ? "down" : "up",
        word: row.hasError
          ? countLabel({ count: row.errorSpanCount, singular: "error" })
          : "OK",
      }),
    },
    facts: [
      {
        id: "stream",
        header: "Stream",
        priority: "low",
        card: true,
        width: "10rem",
        sortValue: (row) => streamNames.get(row.streamId) ?? "Unknown stream",
        cell: (row) => (
          <span className="text-sm text-muted-foreground">
            {streamNames.get(row.streamId) ?? "Unknown stream"}
          </span>
        ),
      },
      {
        id: "duration",
        header: "Duration",
        priority: "high",
        card: true,
        width: "7rem",
        numeric: true,
        sortValue: (row) => row.durationMs,
        cell: (row) => (
          <span className="numeric">
            {formatDuration({ ms: row.durationMs, style: "compact", fractional: true })}
          </span>
        ),
      },
      {
        id: "spans",
        header: "Steps",
        priority: "low",
        card: false,
        width: "6rem",
        numeric: true,
        sortValue: (row) => row.spanCount,
        cell: (row) => <span className="numeric">{row.spanCount}</span>,
      },
      timeColumn<StreamTraceSummary>({
        id: "start",
        header: "Started",
        mode: "datetime",
        width: "11rem",
        value: (row) => row.startTs,
      }),
    ],
  };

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
    return <NoStreamsState signal="traces" />;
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
          <NewerItemsButton pages={pages} noun="traces" />
          <DataTable
            noun={{ singular: "trace", plural: "traces" }}
            data={traces}
            columns={columns}
            getRowId={(row) => `${row.streamId}:${row.traceId}`}
            sortable={false}
            onRowClick={(row) => setFilters({ trace: row.traceId })}
          />
          <LoadOlderFooter pages={pages} noun="traces" />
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
