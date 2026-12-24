import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { readyData, useGlobalScope, usePluginClient } from "@checkstack/frontend-api";
import {
  ChartCard,
  TimeSeriesChart,
  EmptyState,
  QueryErrorState,
  Skeleton,
  formatMetricUnitValue,
  usePerformance,
  useToast,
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
  const { start, end } = useGlobalScope().resolved;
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
        "The trace of this value was not kept, or it is too old.",
      );
    }
    setPendingTraceId(null);
  }, [pendingTraceId, traceFailed, traceDenied, traceMatches, navigate, toast]);

  const bucketsRead = client.getMetricBuckets.useGatedQuery(
    {
      streamId,
      metricName: metricName ?? "",
      from: start,
      to: end,
    },
    // Keep the last chart while the range moves on: it must not flash.
    { enabled: !!metricName, keepPrevious: true },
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
            from: start,
            to: end,
            field: "avg",
          })
        : [],
    }),
    [buckets, start, end],
  );

  const maxSeries: TimeSeries = useMemo(
    () => ({
      id: "max",
      label: "Max",
      points: buckets
        ? toMetricSeries({
            points: buckets.points,
            grain: buckets.grain,
            from: start,
            to: end,
            field: "max",
          })
        : [],
    }),
    [buckets, start, end],
  );

  const hasData = hasMetricSamples(avgSeries.points);
  const metricUnit = metric?.unit;

  return (
    <ChartCard
      title="Metric over time"
      actions={
        <MetricCombobox
          streamId={streamId}
          value={metricName ?? null}
          onChange={setMetric}
          className="w-full sm:w-64"
        />
      }
    >
      {metricName ? (
        bucketsRead.state === "error" ? (
          <QueryErrorState
            error={bucketsRead.error}
            resource="metric values"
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
                  from={start}
                  to={end}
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
            title="No values in this time range"
            description="Choose a longer time range at the top, or check that the source sends this metric."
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
