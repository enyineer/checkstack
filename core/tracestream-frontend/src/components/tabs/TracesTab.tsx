import { useEffect, useMemo, useState } from "react";
import { readyData, useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import {
  DurationInput,
  Input,
  Label,
  Button,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  VirtualList,
  ClickableCard,
  Panel,
  SegmentedControl,
  StatusBadge,
  Skeleton,
  EmptyState,
  cn,
  formatSpanDuration,
  formatRelativeTime,
  QueryBoundary,
} from "@checkstack/ui";
import { Search, X } from "lucide-react";
import {
  TracestreamApi,
  type TraceStatusFilter,
  type TraceSummary,
} from "@checkstack/tracestream-common";
import {
  EMPTY_TRACE_FILTERS,
  hasActiveTraceFilters,
  maxTraceDuration,
  mergeOlderTraces,
  toTraceSearchInput,
  type TraceSearchFilters,
} from "../../lib/trace-search";
import { TraceView } from "../TraceView";

const PAGE_LIMIT = 50;
const STATUS_OPTIONS: { id: TraceStatusFilter | "any"; label: string }[] = [
  { id: "any", label: "Any" },
  { id: "error", label: "Errors" },
  { id: "ok", label: "OK" },
];

export interface TracesTabProps {
  streamId: string;
  /**
   * The open trace, DERIVED from the URL (`?trace=`) by the page: the tab
   * keeps no copy, so browser Back / Forward, a shared link and the in-page
   * Back button can never disagree about which trace is open.
   */
  openTraceId: string | null;
  /** Deep-linked service filter (from the overview top-services / a link). */
  initialServiceName?: string | null;
  /** Open (`id`) or close (`null`) a trace: the page writes it to the URL. */
  onOpenTraceChange: (traceId: string | null) => void;
}

/**
 * Traces tab: a filterable, keyset-paginated trace search. The newest page is a
 * live `useQuery` (auto-invalidated by same-plugin signals, keep-previous so a
 * refresh never yanks scroll); older pages are fetched imperatively and merged
 * with de-duplication ("Load older"). Clicking a row opens the {@link TraceView}
 * waterfall + span detail.
 */
export function TracesTab({
  streamId,
  openTraceId,
  initialServiceName,
  onOpenTraceChange,
}: TracesTabProps) {
  const client = usePluginClient(TracestreamApi);

  const [filters, setFilters] = useState<TraceSearchFilters>(() => ({
    ...EMPTY_TRACE_FILTERS,
    serviceName: initialServiceName ?? null,
  }));
  const [olderPages, setOlderPages] = useState<TraceSummary[]>([]);
  const [nextCursorObj, setNextCursorObj] = useState<
    { startTs: Date; traceId: string } | null
  >(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const openTrace = (traceId: string | null) => onOpenTraceChange(traceId);

  // The range of the top bar.
  const { timeRange, resolved } = useGlobalScope();
  const range = { startDate: resolved.start, endDate: resolved.end };

  const searchInput = toTraceSearchInput({
    streamId,
    filters,
    range,
    limit: PAGE_LIMIT,
  });

  const search = client.searchTraces.useGatedQuery(searchInput, {
    keepPrevious: true,
  });
  const firstPage = readyData(search);
  const isFetching = search.isFetching;

  const { services, operations } = useTraceFacetOptions({
    streamId,
    serviceName: filters.serviceName,
  });

  // Reset accumulated older pages whenever the user-driven facets change.
  const facetKey = JSON.stringify({
    serviceName: filters.serviceName,
    spanName: filters.spanName,
    status: filters.status,
    minDurationMs: filters.minDurationMs,
    maxDurationMs: filters.maxDurationMs,
    traceId: filters.traceId?.trim() ?? null,
    // The range that was picked, not its dates: those move on with every refresh.
    from: timeRange.from,
    to: timeRange.to,
  });
  useEffect(() => {
    setOlderPages([]);
    setNextCursorObj(null);
  }, [facetKey]);

  const traces = useMemo(
    () =>
      mergeOlderTraces({
        current: firstPage?.traces ?? [],
        incoming: olderPages,
      }),
    [firstPage, olderPages],
  );

  const baseCursor = firstPage?.nextCursor ?? null;
  const effectiveCursor =
    olderPages.length > 0 ? nextCursorObj : baseCursor;
  const hasMore = effectiveCursor !== null;
  const visibleMax = maxTraceDuration(traces);

  const loadOlder = async () => {
    if (loadingOlder || !effectiveCursor) return;
    setLoadingOlder(true);
    try {
      const res = await client.searchTraces.call(
        toTraceSearchInput({
          streamId,
          filters,
          range,
          cursor: effectiveCursor,
          limit: PAGE_LIMIT,
        }),
      );
      setOlderPages((prev) =>
        mergeOlderTraces({ current: prev, incoming: res.traces }),
      );
      setNextCursorObj(res.nextCursor);
    } finally {
      setLoadingOlder(false);
    }
  };

  if (openTraceId) {
    return (
      <TraceView
        streamId={streamId}
        traceId={openTraceId}
        onBack={() => openTrace(null)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        {/* Row 1: trace id lookup. */}
        <Input
          leadingIcon={<Search />}
          value={filters.traceId ?? ""}
          onChange={(e) =>
            setFilters((f) => ({ ...f, traceId: e.target.value || null }))
          }
          placeholder="Paste a trace ID"
          className="font-mono"
          aria-label="Find a trace by its ID"
        />

        {/* Row 2: service + operation + status + duration bounds. */}
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={filters.serviceName ?? "all"}
            onValueChange={(v) =>
              setFilters((f) => ({
                ...f,
                serviceName: v === "all" ? null : v,
                // Clear a now-orphaned operation when the service changes.
                spanName: null,
              }))
            }
          >
            <SelectTrigger className="w-full sm:w-52" aria-label="Filter by service">
              <SelectValue placeholder="Any service" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any service</SelectItem>
              {services.map((s) => (
                <SelectItem key={s.serviceName} value={s.serviceName}>
                  {s.serviceName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.spanName ?? "all"}
            onValueChange={(v) =>
              setFilters((f) => ({ ...f, spanName: v === "all" ? null : v }))
            }
            disabled={filters.serviceName === null}
          >
            <SelectTrigger
              className="w-full sm:w-52"
              aria-label="Filter by operation"
            >
              <SelectValue placeholder="Any operation" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any operation</SelectItem>
              {operations.map((o) => (
                <SelectItem key={o.spanName} value={o.spanName}>
                  <span className="font-mono text-xs">{o.spanName}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <SegmentedControl
            ariaLabel="Trace status"
            size="sm"
            options={STATUS_OPTIONS.map((opt) => ({ value: opt.id, label: opt.label }))}
            value={filters.status ?? "any"}
            onValueChange={(next) =>
              setFilters((f) => ({
                ...f,
                status: next === "any" ? null : next,
              }))
            }
          />

          <div className="flex items-center gap-2">
            <Label htmlFor="traces-min-duration" className="text-xs text-muted-foreground">
              Slower than
            </Label>
            <DurationInput
              id="traces-min-duration"
              storedAs="ms"
              unitAriaLabel="Minimum duration unit"
              value={filters.minDurationMs}
              onValueChange={(next) => setFilters((f) => ({ ...f, minDurationMs: next }))}
            />
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="traces-max-duration" className="text-xs text-muted-foreground">
              Faster than
            </Label>
            <DurationInput
              id="traces-max-duration"
              storedAs="ms"
              unitAriaLabel="Maximum duration unit"
              value={filters.maxDurationMs}
              onValueChange={(next) => setFilters((f) => ({ ...f, maxDurationMs: next }))}
            />
          </div>

          {hasActiveTraceFilters(filters) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters(EMPTY_TRACE_FILTERS)}
            >
              <X className="size-4" />
              Clear
            </Button>
          )}
        </div>
      </Panel>

      <QueryBoundary
        query={search}
        resource="traces"
        loading={<div className="space-y-2" aria-busy="true">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>}
        empty={<EmptyState
          icon={<Search className="h-8 w-8" />}
          title="No matching traces"
          description={
            filters.serviceName === null
              ? "Remove a filter, or choose a longer time range at the top."
              : "Remove a filter, or choose a longer time range at the top. A trace whose steps are no longer kept is found only by its first step."
          }
        />}
        isEmpty={() => traces.length === 0}
      >
        {() => (<>
          <Panel
            padding="none"
            className={cn("overflow-hidden", isFetching && "opacity-70")}
          >
            <VirtualList
              items={traces}
              getKey={({ item }) => item.traceId}
              estimateSize={() => 56}
              className="h-[60dvh]"
              renderItem={({ item }) => (
                <TraceSummaryRow
                  trace={item}
                  maxDurationMs={visibleMax}
                  onOpen={() => openTrace(item.traceId)}
                />
              )}
            />
          </Panel>

          <div className="flex justify-center">
            {hasMore ? (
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
        </>)}
      </QueryBoundary>
    </div>
  );
}

/**
 * The service / operation filter options. Picker options only (they never
 * feed the results' empty state): an unloaded list offers no options.
 */
function useTraceFacetOptions({
  streamId,
  serviceName,
}: {
  streamId: string;
  serviceName: string | null;
}) {
  const client = usePluginClient(TracestreamApi);
  const servicesRead = client.listServices.useGatedQuery({ streamId });
  const operationsRead = client.listOperations.useGatedQuery(
    { streamId, serviceName: serviceName ?? "" },
    { enabled: serviceName !== null },
  );
  return {
    services: readyData(servicesRead)?.services ?? [],
    operations: readyData(operationsRead)?.operations ?? [],
  };
}

function TraceSummaryRow({
  trace,
  maxDurationMs,
  onOpen,
}: {
  trace: TraceSummary;
  maxDurationMs: number;
  onOpen: () => void;
}) {
  const widthPct =
    maxDurationMs > 0 ? Math.max(2, (trace.durationMs / maxDurationMs) * 100) : 0;
  return (
    <ClickableCard
      onActivate={onOpen}
      ariaLabel={`Open trace ${trace.rootSpanName ?? "without a name"}`}
      className="flex w-full items-center gap-3 border-b border-border/40 bg-card px-3 py-2 text-left hover:bg-surface-inset"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="min-w-0 truncate text-sm font-medium text-foreground">
            {trace.rootSpanName ?? "without a name"}
          </span>
          {trace.hasError && (
            <StatusBadge status="down" label="Error" />
          )}
        </div>
        <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
          <span className="truncate">
            {trace.rootServiceName ?? "unknown service"}
          </span>
          <span className="tabular-nums">
            {countLabel({ count: trace.spanCount, singular: "step" })}
          </span>
          <span className="tabular-nums">
            {formatRelativeTime(trace.startTs)}
          </span>
        </div>
      </div>
      <div className="hidden w-40 shrink-0 items-center gap-2 sm:flex">
        <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-surface-inset">
          <div
            className={cn(
              "h-full",
              trace.hasError
                ? "bg-status-down"
                : "bg-[hsl(var(--chart-1))]",
            )}
            style={{ width: `${widthPct}%` }}
          />
        </div>
      </div>
      <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
        {formatSpanDuration(trace.durationMs)}
      </span>
    </ClickableCard>
  );
}
