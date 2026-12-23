import { useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  ChartCard,
  EmptyState,
  QueryErrorState,
  Skeleton,
  TimeSeriesChart,
  cn,
  focusRing,
  formatMetricUnitValue,
  usePerformance,
  type TimeSeries,
} from "@checkstack/ui";
import { CatalogApi } from "@checkstack/catalog-common";
import { countLabel } from "@checkstack/common";
import {
  MetricstreamApi,
  mapMetricUnit,
  seriesLimitNotice,
} from "@checkstack/metricstream-common";
import {
  filterStreamsByEnvironment,
  mergeStreamOptions,
  needsFilterOptions,
  type SignalsExplorerTabContext,
  type SignalsFilterOptions,
} from "@checkstack/telemetry-common";
import { NoStreamsState, SignalsScopeNotice } from "@checkstack/telemetry-frontend";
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
  const bucketsRead = client.getMetricBuckets.useGatedQuery(
    { streamId, metricName, from: range.start, to: range.end },
    { placeholderData: (previous) => previous },
  );
  const data = readyData(bucketsRead);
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

  // A caller who may not read this stream's buckets gets no chart at all.
  if (bucketsRead.state === "denied") return null;

  return (
    <ChartCard title={`${metricName} - ${streamName}`}>
      {bucketsRead.state === "error" ? (
        <QueryErrorState
          error={bucketsRead.error}
          resource="metric samples"
          onRetry={() => void bucketsRead.refetch()}
        />
      ) : bucketsRead.state === "ready" ? hasMetricSamples(series.avg.points) ? (
        <>
          <TimeSeriesChart
            primary={series.avg}
            secondary={series.max}
            ariaLabel={`${metricName} on ${streamName}, average and max over time`}
            formatY={(value) =>
              formatMetricUnitValue({ value, unit: data?.unit ?? undefined })
            }
            height={192}
            unit={mapMetricUnit({ unit: data?.unit, metricName })}
            renderBelow={({ left }) => (
              <ExemplarLane
                plotLeft={left}
                exemplars={data?.exemplars ?? []}
                from={range.start}
                to={range.end}
                // Exemplars jump to the trace in the explorer's Traces tab.
                onSelect={(traceId) => void navigate(traceHref(traceId))}
                isLowPower={isLowPower}
              />
            )}
          />
          {data?.seriesLimit !== undefined && (
            <p className="mt-1 text-xs text-muted-foreground">
              {seriesLimitNotice({ seriesLimit: data.seriesLimit })}
            </p>
          )}
        </>
      ) : (
        <EmptyState
          title="No samples in this range"
          description="Widen the time range, or check that the source is sending."
          footprint="chart"
        />
      ) : (
        <Skeleton variant="chart" />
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

  const names = client.listMetricNamesAcrossStreams.useGatedQuery(
    { ...scope, ...(filters.q ? { query: filters.q } : {}) },
    { placeholderData: (previous) => previous },
  );
  // Filter options / grouping input; the list itself handles every state below.
  const namesData = readyData(names);
  const groups = useMemo(
    () => groupMetricNames({ names: namesData?.names ?? [] }),
    [namesData],
  );
  const selected = groups.find((group) => group.name === filters.metric);

  // Choices load lazily: the stream list only while the user picks a stream
  // (chips and table cells take names from the streams the reads covered),
  // the system list while picking one or when the URL already holds one (its
  // chip needs the name). The default view loads neither list.
  // Picker options: a failed or denied list just offers fewer choices.
  const streamList = readyData(
    client.listStreams.useGatedQuery(undefined, {
      enabled: pickerKey === "stream",
    }),
  );
  const systemList = readyData(
    catalogClient.listSystems.useGatedQuery(
      {},
      {
        enabled: needsFilterOptions({
          filters,
          pickerKey,
          filterKey: "system",
        }),
      },
    ),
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
        covered: namesData?.streams,
      }),
      system: (systemList?.systems ?? []).map((system) => ({
        value: system.id,
        label: system.name,
      })),
      metric: groups.map((group) => ({ value: group.name, label: group.name })),
    }),
    [listedStreams, namesData, systemList, groups],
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

  if (names.state === "error") {
    return (
      <QueryErrorState
        error={names.error}
        resource="metrics"
        onRetry={() => void names.refetch()}
      />
    );
  }
  if (names.state === "denied" || names.state === "idle") return null;
  if (names.state === "ready" && names.data.streams.length === 0) {
    return <NoStreamsState kind="metric" />;
  }

  return (
    <div className="space-y-4">
      {names.state === "ready" && <SignalsScopeNotice scope={names.data} />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[18rem_1fr]">
        <section
          aria-label="Metrics"
          className="max-h-[70dvh] overflow-y-auto rounded-md border border-border bg-card"
        >
          {names.state === "loading" ? (
            <div className="space-y-2 p-2" aria-busy="true">
              <Skeleton variant="row" />
              <Skeleton variant="row" />
            </div>
          ) : groups.length === 0 ? (
            <p className="p-3 text-sm text-muted-foreground">
              No metrics in scope.
            </p>
          ) : (
            <>
            <p className="border-b border-border px-3 py-2 text-xs text-muted-foreground">
              {countLabel({ count: groups.length, singular: "metric" })},{" "}
              {countLabel({
                count: groups.reduce((sum, group) => sum + group.seriesCount, 0),
                singular: "series",
                plural: "series",
              })}{" "}
              (the number on the tab counts series)
            </p>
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
                      {countLabel({ count: group.seriesCount, singular: "series", plural: "series" })}
                      {group.streamIds.length > 1 &&
                        ` - ${countLabel({ count: group.streamIds.length, singular: "stream" })}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            </>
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
                  streamName={streamNames.get(streamId) ?? "Unknown stream"}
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
              description="Choose a metric from the list to see its average and peak over the selected time range, per stream."
              footprint="chart"
            />
          )}
          {selected && selected.streamIds.length > MAX_METRIC_CHARTS && (
            <p className="text-xs text-muted-foreground">
              Showing {MAX_METRIC_CHARTS} of {countLabel({ count: selected.streamIds.length, singular: "stream" })}
              with this metric. Add a stream filter to pick others.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
