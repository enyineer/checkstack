import { useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  ChartCard,
  EmptyState,
  QueryErrorState,
  Skeleton,
  TimeSeriesChart,
  cn,
  focusRing,
  formatNumber,
  formatMetricUnitValue,
  usePerformance,
  type TimeSeries,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import { MetricstreamApi } from "@checkstack/metricstream-common";
import {
  filterStreamsByEnvironment,
  mergeStreamOptions,
  needsFilterOptions,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
} from "@checkstack/telemetry-common";
import { SignalsScopeNotice } from "@checkstack/telemetry-frontend";
import { LineChart } from "lucide-react";
import { hasMetricSamples, toMetricSeries } from "../../lib/metric-series";
import {
  groupMetricNames,
  MAX_METRIC_CHARTS,
  metricsOpenAsQueryHref,
  toMetricStreamScope,
} from "../../lib/signals-tab.logic";
import { ExemplarLane } from "../ExemplarLane";

/** One stream's chart of the selected metric (average, with the max as a dashed line). */
function StreamMetricChart({
  streamId,
  streamName,
  metricName,
  from,
  to,
  traceHref,
}: {
  streamId: string;
  streamName: string;
  metricName: string;
  from: string;
  to: string;
  traceHref: (traceId: string) => string;
}) {
  const client = usePluginClient(MetricstreamApi);
  const { isLowPower } = usePerformance();
  const navigate = useNavigate();
  const range = useMemo(
    () => ({ start: new Date(from), end: new Date(to) }),
    [from, to],
  );
  const { data, isLoading } = client.getMetricBuckets.useQuery(
    { streamId, metricName, from: range.start, to: range.end },
    { placeholderData: (previous) => previous },
  );
  const series = useMemo(() => {
    const build = (field: "avg" | "max", label: string): TimeSeries => ({
      id: field,
      label,
      points: data
        ? toMetricSeries({
            points: data.points,
            grain: data.grain,
            from: range.start,
            to: range.end,
            field,
          })
        : [],
    });
    return { avg: build("avg", "Average"), max: build("max", "Max") };
  }, [data, range]);

  return (
    <ChartCard title={`${metricName} - ${streamName}`}>
      {isLoading ? (
        <Skeleton variant="chart" />
      ) : hasMetricSamples(series.avg.points) ? (
        <>
          <TimeSeriesChart
            primary={series.avg}
            secondary={series.max}
            ariaLabel={`${metricName} on ${streamName}, average and max over time`}
            formatY={(value) =>
              formatMetricUnitValue({ value, unit: data?.unit ?? undefined })
            }
            height={192}
          />
          <ExemplarLane
            exemplars={data?.exemplars ?? []}
            from={range.start}
            to={range.end}
            // Exemplars jump to the trace in the explorer's Traces tab.
            onSelect={(traceId) => void navigate(traceHref(traceId))}
            isLowPower={isLowPower}
          />
        </>
      ) : (
        <EmptyState
          title="No samples in this range"
          description="Widen the time range, or check that the source is sending."
          footprint="chart"
        />
      )}
    </ChartCard>
  );
}

/**
 * Metrics tab of the Signals explorer: every metric name across the metric
 * streams in scope, and charts of the selected one per stream that carries it.
 */
export function MetricsSignalsTab({
  filters,
  environmentId,
  from,
  to,
  pickerKey,
  reportFilterOptions,
  setOpenAsQuery,
  buildHref,
}: SignalsExplorerTabContext) {
  const client = usePluginClient(MetricstreamApi);
  const catalogClient = usePluginClient(CatalogApi);
  const scope = useMemo(() => toMetricStreamScope({ filters, environmentId }),
    [filters, environmentId],);

  const names = client.listMetricNamesAcrossStreams.useQuery(
    { ...scope, ...(filters.q ? { query: filters.q } : {}) },
    { placeholderData: (previous) => previous },
  );
  const groups = useMemo(
    () => groupMetricNames({ names: names.data?.names ?? [] }),
    [names.data],
  );
  const selected = groups.find((group) => group.name === filters.metric);

  // Choices load lazily: the stream list only while the user picks a stream
  // (chips and table cells take names from the streams the reads covered),
  // the system list while picking one or when the URL already holds one (its
  // chip needs the name). The default view loads neither list.
  const { data: streamList } = client.listStreams.useQuery(undefined, {
    enabled: pickerKey === "stream",
  });
  const { data: systemList } = catalogClient.listSystems.useQuery(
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
        covered: names.data?.streams,
      }),
      system: (systemList?.systems ?? []).map((system) => ({
        value: system.id,
        label: system.name,
      })),
      metric: groups.map((group) => ({ value: group.name, label: group.name })),
    }),
    [listedStreams, names.data, systemList, groups],
  );
  useEffect(() => reportFilterOptions(options), [options, reportFilterOptions]);

  useEffect(() => {
    const href = metricsOpenAsQueryHref({ filters, group: selected });
    setOpenAsQuery(href ? { href } : undefined);
  }, [filters, selected, setOpenAsQuery]);

  const streamNames = useMemo(
    () => new Map((options.stream ?? []).map((o) => [o.value, o.label])),
    [options.stream],
  );
  const traceHref = (traceId: string) =>
    buildHref({ kind: "traces", filters: { trace: traceId } });

  if (names.isError) {
    return (
      <QueryErrorState
        error={names.error}
        resource="metrics"
        onRetry={() => void names.refetch()}
      />
    );
  }

  return (
    <div className="space-y-4">
      {names.data && <SignalsScopeNotice scope={names.data} />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_1fr]">
        <section
          aria-label="Metrics"
          className="max-h-[70vh] overflow-y-auto rounded-md border border-border bg-card"
        >
          {names.isLoading ? (
            <div className="space-y-2 p-2" aria-busy="true">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          ) : groups.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">
              No metrics in scope.
            </p>
          ) : (
            <ul>
              {groups.map((group) => (
                <li key={group.name}>
                  <Link
                    to={buildHref({
                      kind: "metrics",
                      filters: { ...filters, metric: group.name },
                    })}
                    replace
                    className={cn(
                      "block border-b border-border px-3 py-2 text-sm hover:bg-hover",
                      group.name === filters.metric && "bg-surface-inset",
                      focusRing,
                    )}
                  >
                    <span className="block truncate font-mono text-xs text-foreground">
                      {group.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {group.type} - {formatNumber(group.seriesCount)} series
                      {group.streamIds.length > 1 &&
                        ` - ${group.streamIds.length} streams`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <div className="space-y-4">
          {selected ? (
            selected.streamIds
              .slice(0, MAX_METRIC_CHARTS)
              .map((streamId) => (
                <StreamMetricChart
                  key={streamId}
                  streamId={streamId}
                  streamName={streamNames.get(streamId) ?? streamId}
                  metricName={selected.name}
                  from={from}
                  to={to}
                  traceHref={traceHref}
                />
              ))
          ) : (
            <EmptyState
              icon={<LineChart className="h-6 w-6" />}
              title="Pick a metric to chart"
              description="Choose a metric on the left to see its average and peak over the selected time range, per stream."
              footprint="chart"
            />
          )}
          {selected && selected.streamIds.length > MAX_METRIC_CHARTS && (
            <p className="text-xs text-muted-foreground">
              Showing {MAX_METRIC_CHARTS} of {selected.streamIds.length} streams
              with this metric. Add a stream filter to pick others.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
