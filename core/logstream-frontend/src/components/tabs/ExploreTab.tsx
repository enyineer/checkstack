import { useEffect, useMemo, useState } from "react";
import {
  accessApiRef,
  readyData,
  useApi,
  useGlobalScope,
  usePluginClient,
} from "@checkstack/frontend-api";
import {
  Input,
  SearchInput,
  Button,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  VirtualList,
  useIsMobile,
  Skeleton,
  EmptyState,
  cn,
  Panel,
  QueryBoundary,
} from "@checkstack/ui";
import {
  LogstreamApi,
  type LogEvent,
} from "@checkstack/logstream-common";
import { Search, Waypoints, X } from "lucide-react";
import {
  LoadOlderFooter,
  NewerItemsButton,
  useOlderPages,
} from "@checkstack/telemetry-frontend";
import { useDebouncedValue } from "@checkstack/ui";
import {
  hasActiveFilters,
  toggleBand,
  toSearchInput,
  type ExploreFilters,
} from "../../lib/explore-filters";
import { estimateLogRowHeight, LogEventRow } from "../LogEventRow";
import { SeverityBandPills } from "../SeverityBandPills";
import { PatternOccurrencesChart } from "../PatternOccurrencesChart";
import { PatternBuilderDialog } from "../PatternBuilderDialog";

const PAGE_LIMIT = 100;

export interface ExploreTabProps {
  streamId: string;
  /** Initial deep-link filters (from the overview/patterns tabs). */
  initialPatternId?: string | null;
  /** Exact trace-id to pre-fill (from a `?traceId=` deep link, e.g. the trace
   * view's correlated-logs panel). */
  initialTraceId?: string | null;
}

/**
 * The stream's patterns for the pattern filter and the row labels. Options
 * and labels only: an unread list offers no patterns, it never renders an
 * empty state.
 */
function useStreamPatterns({ streamId }: { streamId: string }) {
  const client = usePluginClient(LogstreamApi);
  const patterns = client.listPatterns.useGatedQuery({ streamId, limit: 500 });
  return readyData(patterns);
}

/**
 * Explore tab: a filterable, keyset-paginated log viewer. The newest page is a
 * live gated read (auto-invalidated by same-plugin signals, keep-previous so a
 * refresh never yanks scroll); older pages come through {@link useOlderPages}.
 */
export function ExploreTab({
  streamId,
  initialPatternId,
  initialTraceId,
}: ExploreTabProps) {
  const isMobile = useIsMobile();
  const client = usePluginClient(LogstreamApi);
  const accessApi = useApi(accessApiRef);

  // The pattern-authoring verdict, resolved ONCE for the whole list (never a
  // per-row hook - rows are virtualized, see `.claude/rules/performance.md`).
  const { allowed: canCreatePattern } = accessApi.useProcedureAccess(
    LogstreamApi.contract.createPattern,
    { streamId },
  );
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderSeed, setBuilderSeed] = useState<string | undefined>();

  const [filters, setFilters] = useState<ExploreFilters>(() => ({
    text: "",
    severityBands: [],
    patternId: initialPatternId ?? null,
    traceId: initialTraceId ?? "",
  }));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const debouncedText = useDebouncedValue(filters.text, 300);
  const debouncedTraceId = useDebouncedValue(filters.traceId, 300);

  // The range of the top bar bounds the search and the chart above it alike.
  const { timeRange, resolved } = useGlobalScope();
  const effectiveFilters: ExploreFilters = {
    ...filters,
    text: debouncedText,
    traceId: debouncedTraceId,
  };

  const searchInput = toSearchInput({
    streamId,
    filters: effectiveFilters,
    range: resolved,
    limit: PAGE_LIMIT,
  });

  const search = client.searchEvents.useGatedQuery(searchInput, {
    keepPrevious: true,
  });
  const firstPage = readyData(search);

  const patterns = useStreamPatterns({ streamId });
  const patternTemplates = useMemo(
    () => new Map((patterns ?? []).map((p) => [p.id, p.template])),
    [patterns],
  );

  // The older pages and the open row stay until the USER-driven facets change.
  // Keyed on the range that was picked, not on its dates: those move on with
  // every refresh, which would throw the older pages away.
  const facetKey = JSON.stringify({
    streamId,
    text: debouncedText.trim(),
    traceId: debouncedTraceId.trim(),
    severityBands: filters.severityBands,
    patternId: filters.patternId,
    from: timeRange.from,
    to: timeRange.to,
  });
  useEffect(() => setExpandedId(null), [facetKey]);

  const newest = useMemo(
    () =>
      firstPage && { items: firstPage.events, nextCursor: firstPage.nextCursor },
    [firstPage],
  );
  const pages = useOlderPages({
    resetKey: facetKey,
    newest,
    isCurrent: search.state === "ready" && !search.isPlaceholderData,
    getKey: (event) => event.id,
    load: async (cursor) => {
      const page = await client.searchEvents.call({ ...searchInput, cursor });
      return { items: page.events, nextCursor: page.nextCursor };
    },
  });
  const events = pages.items;

  const filterToPattern = (patternId: string) =>
    setFilters((f) => ({ ...f, patternId }));

  // Seed the builder from the clicked line. A classified line's pattern template
  // is the masked source of truth; an as-yet-unclassified line is masked
  // server-side (the exact ingest masker) so its chips can't drift, falling back
  // to the raw body only if masking fails (the live preview then flags it).
  const openBuilderForEvent = async (event: LogEvent) => {
    let seed = event.patternId
      ? patternTemplates.get(event.patternId)
      : undefined;
    if (!seed) {
      try {
        const { template } = await client.maskLine.call({
          streamId,
          body: event.body.slice(0, 32_768),
        });
        seed = template;
      } catch {
        seed = event.body;
      }
    }
    setBuilderSeed(seed);
    setBuilderOpen(true);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Toolbar: two structured rows so the search field never gets squeezed
          out by the (many) fixed-width controls. Row 1: search.
          Row 2: severity pills + pattern filter + clear. */}
      <Panel className="flex flex-col gap-3">
        <SearchInput
          what="log lines"
          value={filters.text}
          onValueChange={(text) => setFilters((f) => ({ ...f, text }))}
        />

        <div className="flex flex-wrap items-center gap-2">
          <SeverityBandPills
            value={filters.severityBands}
            onToggle={(band) =>
              setFilters((f) => ({
                ...f,
                severityBands: toggleBand(f.severityBands, band),
              }))
            }
          />

          <Select
            value={filters.patternId ?? "all"}
            onValueChange={(v) =>
              setFilters((f) => ({ ...f, patternId: v === "all" ? null : v }))
            }
          >
            <SelectTrigger
              className="w-full max-w-full truncate sm:w-64"
              aria-label="Filter by pattern"
            >
              <SelectValue placeholder="Any pattern" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any pattern</SelectItem>
              {(patterns ?? []).map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  <span className="font-mono text-xs">{p.template}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative w-full min-w-0 sm:w-64">
            <Input
              leadingIcon={<Waypoints />}
              value={filters.traceId}
              onChange={(e) =>
                setFilters((f) => ({ ...f, traceId: e.target.value }))
              }
              placeholder="Trace ID"
              className="font-mono text-xs"
              aria-label="Filter by trace ID"
            />
          </div>

          {hasActiveFilters(filters) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                setFilters({
                  text: "",
                  severityBands: [],
                  patternId: null,
                  traceId: "",
                })
              }
            >
              <X className="size-4" />
              Clear
            </Button>
          )}
        </div>
      </Panel>

      {/* Occurrences-over-time for the focused pattern (single lightweight
          query over the same range as the results). */}
      {filters.patternId && (
        <PatternOccurrencesChart
          streamId={streamId}
          patternId={filters.patternId}
          from={resolved.start}
          to={resolved.end}
        />
      )}

      {/* Results */}
      <QueryBoundary
        query={search}
        resource="logs"
        loading={<div className="space-y-2" aria-busy="true">
          <Skeleton variant="row" />
          <Skeleton variant="row" />
          <Skeleton variant="row" />
        </div>}
        empty={<EmptyState
          icon={<Search className="h-8 w-8" />}
          title="No matching logs"
          description="Remove a filter, or choose a longer time range at the top."
        />}
        isEmpty={() => events.length === 0}
      >
        {() => (<>
          <NewerItemsButton pages={pages} noun="lines" />
          <div
            className={cn(
              "overflow-hidden rounded-lg border bg-card",
              search.isFetching && "opacity-70",
            )}
          >
            <VirtualList
              items={events}
              getKey={({ item }) => item.id}
              estimateSize={({ item }) =>
                estimateLogRowHeight({
                  expanded: expandedId === item.id,
                  isMobile,
                })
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
                  onFilterPattern={filterToPattern}
                  canCreatePattern={canCreatePattern}
                  onCreatePattern={() => void openBuilderForEvent(item)}
                />
              )}
            />
          </div>

          <LoadOlderFooter pages={pages} noun="lines" />
        </>)}
      </QueryBoundary>

      <PatternBuilderDialog
        streamId={streamId}
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        initialTemplate={builderSeed}
        maskLine={(body) =>
          client.maskLine.call({ streamId, body }).then((r) => r.template)
        }
      />
    </div>
  );
}
