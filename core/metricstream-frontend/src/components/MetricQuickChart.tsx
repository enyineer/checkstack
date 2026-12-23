import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  ChartCard,
  TimeSeriesChart,
  DateRangeFilter,
  DateRangePreset,
  getPresetRange,
  EmptyState,
  QueryErrorState,
  Skeleton,
  formatMetricUnitValue,
  usePerformance,
  useToast,
  type DateRange,
  type TimeSeries,
} from "@checkstack/ui";
import { LineChart } from "lucide-react";
import {
  MetricstreamApi,
  mapMetricUnit,
  seriesLimitNotice,
} from "@checkstack/metricstream-common";
import {
  TracestreamApi,
  buildSignalsTraceHref,
} from "@checkstack/tracestream-common";
import { toMetricSeries, hasMetricSamples } from "../lib/metric-series";
import { ExemplarLane } from "./ExemplarLane";
import { MetricCombobox, type MetricChoice } from "./MetricCombobox";

export interface MetricQuickChartProps {
  streamId: string;
}

/** The default window: the last 24 hours, the first preset of the range picker. */
function last24h(): DateRange {
  return getPresetRange(DateRangePreset.Last24Hours);
}

/**
 * Overview quick-chart: pick a metric (searchable, server-filtered) and see its
 * windowed shape. The focal line is the per-bucket AVERAGE; a dashed envelope
 * traces the per-bucket MAX so spread reads at a glance (the chart supports one
 * secondary line, not a per-point min/max band). Series are null-filled across
 * the full bucket axis so gaps stay honest and spacing is correct.
 */
export function MetricQuickChart({ streamId }: MetricQuickChartProps) {
  const client = usePluginClient(MetricstreamApi);
  const traceClient = usePluginClient(TracestreamApi);
  const navigate = useNavigate();
  const toast = useToast();
  const { isLowPower } = usePerformance();
  const [range, setRange] = useState<DateRange>(last24h);
  const [metric, setMetric] = useState<MetricChoice | undefined>();
  const metricName = metric?.name;

  // Exemplar -> trace jump-off: on marker click, resolve which stream holds the
  // trace, then deep-link into its waterfall (or toast when it was not
  // sampled/retained). The lookup is keyed on the traceId, so switching markers
  // never navigates with a stale match.
  const [pendingTraceId, setPendingTraceId] = useState<string | null>(null);
  const traceRead = traceClient.findTraceById.useGatedQuery(
    { traceId: pendingTraceId ?? "" },
    { enabled: pendingTraceId !== null },
  );
  const traceFailed = traceRead.state === "error";
  const traceDenied = traceRead.state === "denied";
  const traceMatches = readyData(traceRead);
  useEffect(() => {
    if (pendingTraceId === null) return;
    // A failed or denied lookup must not read as "not sampled".
    if (traceFailed) {
      toast.error("The trace lookup failed. Try again.");
      setPendingTraceId(null);
      return;
    }
    if (traceDenied) {
      toast.info("You do not have access to traces.");
      setPendingTraceId(null);
      return;
    }
    if (traceMatches === undefined) return;
    const match = traceMatches.matches[0];
    if (match) {
      navigate(
        buildSignalsTraceHref({
          streamId: match.id,
          traceId: pendingTraceId,
          startTs: match.summary.startTs,
          endTs: match.summary.lastSpanAt,
        }),
      );
    } else {
      toast.info(
        "No trace found for this exemplar. It may not have been sampled or has expired.",
      );
    }
    setPendingTraceId(null);
  }, [pendingTraceId, traceFailed, traceDenied, traceMatches, navigate, toast]);

  const bucketsRead = client.getMetricBuckets.useGatedQuery(
    {
      streamId,
      metricName: metricName ?? "",
      from: range.startDate,
      to: range.endDate,
    },
    { enabled: !!metricName },
  );
  const buckets = readyData(bucketsRead);

  const avgSeries: TimeSeries = useMemo(
    () => ({
      id: "avg",
      label: "Average",
      points: buckets
        ? toMetricSeries({
            points: buckets.points,
            grain: buckets.grain,
            from: range.startDate,
            to: range.endDate,
            field: "avg",
          })
        : [],
    }),
    [buckets, range],
  );

  const maxSeries: TimeSeries = useMemo(
    () => ({
      id: "max",
      label: "Max",
      points: buckets
        ? toMetricSeries({
            points: buckets.points,
            grain: buckets.grain,
            from: range.startDate,
            to: range.endDate,
            field: "max",
          })
        : [],
    }),
    [buckets, range],
  );

  const hasData = hasMetricSamples(avgSeries.points);
  const metricUnit = metric?.unit;

  return (
    <ChartCard
      title="Metric explorer"
      actions={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <MetricCombobox
            streamId={streamId}
            value={metricName ?? null}
            onChange={setMetric}
            className="w-64"
          />
          {/* The time-range filter wraps to its own line when tight, so both
              custom datetime pickers stay reachable. */}
          <DateRangeFilter value={range} onValueChange={setRange} />
        </div>
      }
    >
      {metricName ? (
        bucketsRead.state === "error" ? (
          <QueryErrorState
            error={bucketsRead.error}
            resource="metric samples"
            onRetry={() => void bucketsRead.refetch()}
          />
        ) : bucketsRead.state === "ready" ? hasData ? (
          <>
            <TimeSeriesChart
              primary={avgSeries}
              secondary={maxSeries}
              ariaLabel={`${metricName} average and max over time`}
              formatY={(value) =>
                formatMetricUnitValue({ value, unit: metricUnit ?? undefined })
              }
              // Same 192px footprint as the `chart` Skeleton / EmptyState, so
              // swapping between the three states never shifts the layout.
              height={192}
              maxValue={metricUnit === "%" ? 100 : undefined}
              unit={mapMetricUnit({ unit: metricUnit, metricName })}
              renderBelow={({ left }) => (
                <ExemplarLane
                  plotLeft={left}
                  exemplars={buckets?.exemplars ?? []}
                  from={range.startDate}
                  to={range.endDate}
                  onSelect={setPendingTraceId}
                  pendingTraceId={pendingTraceId}
                  isLowPower={isLowPower}
                />
              )}
            />
            {buckets?.seriesLimit !== undefined && (
              <p className="mt-1 text-xs text-muted-foreground">
                {seriesLimitNotice({ seriesLimit: buckets.seriesLimit })}
              </p>
            )}
          </>
        ) : (
          <EmptyState
            title="No samples in this range"
            description="This metric has no data in the selected time range. Widen the range or check that the source is sending."
            footprint="chart"
          />
        ) : (
          <Skeleton variant="chart" />
        )
      ) : (
        <EmptyState
          icon={<LineChart className="h-6 w-6" />}
          title="Pick a metric to chart"
          description="Choose one of this stream's metrics to see its average and peak over the selected time."
          footprint="chart"
        />
      )}
    </ChartCard>
  );
}
