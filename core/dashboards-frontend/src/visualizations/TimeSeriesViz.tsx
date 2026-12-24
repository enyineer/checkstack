import React, { useMemo, useState } from "react";
import { LineChart as LineChartIcon } from "lucide-react";
import {
  collectSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import {
  MultiSeriesChart,
  SeriesLegend,
  assignSeriesStyles,
  cn,
  legendHeightPx,
  nextHiddenSet,
  useLegendRowPx,
  type PlotBand,
  type PlotLine,
  type PlotSeries,
  type SeriesLegendItem,
} from "@checkstack/ui";
import { formatTimeSpan, formatTimestamp, formatValue } from "../lib/format";
import { THRESHOLD_CSS, THRESHOLD_TEXT_CSS } from "../lib/thresholds";
import { seriesDisplayNames, panelNote } from "../lib/series-names";
import {
  allIntegers,
  bucketSeries,
  legendSummary,
  niceBucketMs,
  rowsToPlotPoints,
  toPlotPoints,
  uniqueSeriesIds,
} from "../lib/chart-data";
import {
  TimeSeriesOptionsSchema,
  parseOptions,
} from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";
import { PanelNote } from "../components/PanelNote";
import { PANEL_NOTE_PX } from "../lib/content-height";

/**
 * Multi-series time series on the shared chart kit: lines, areas or bars
 * (optionally stacked), a legend with a color/dash swatch per series and
 * optional value columns (Enter/Space isolates a series, Shift toggles it),
 * a hover crosshair with a tooltip sorted by value, threshold lines or bands,
 * and drag-to-zoom on the time axis.
 */
export const TimeSeriesViz: React.FC<VisualizationProps> = ({
  frames,
  options: rawOptions,
  width,
  height,
  timeRange,
  onTimeRangeChange,
}) => {
  const options = parseOptions({
    schema: TimeSeriesOptionsSchema,
    options: rawOptions,
  });
  const series = useMemo(
    () => uniqueSeriesIds({ series: collectSeries({ frames }) }),
    [frames],
  );
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  // Styles are assigned over ALL series so hiding one never recolors the rest.
  const styles = useMemo(
    () =>
      assignSeriesStyles({
        ids: series.map((s) => s.id),
        otherIds: new Set(
          series.filter((s) => s.otherCount !== undefined).map((s) => s.id),
        ),
      }),
    [series],
  );
  const names = useMemo(() => seriesDisplayNames({ series }), [series]);
  const rowPx = useLegendRowPx();
  const visible = useMemo(
    () => series.filter((s) => !hidden.has(s.id)),
    [series, hidden],
  );
  const bars = options.style === "bars";
  // A side legend only when the plot keeps most of the width.
  const vertical = options.legend === "right" && width >= 760;
  const legendWidth = vertical
    ? Math.round(
        Math.min(
          options.legendValues ? 380 : 260,
          width * (options.legendValues ? 0.38 : 0.28),
        ),
      )
    : 0;
  const chartWidth = Math.max(80, width - legendWidth);
  const fromMs = timeRange.from.getTime();
  const toMs = timeRange.to.getTime();
  // Bars are drawn per aligned time bucket (at least ~14px each), never per
  // raw point - hundreds of hairline bars are unreadable.
  const bucketMs = bars
    ? niceBucketMs({
        spanMs: toMs - fromMs,
        maxBuckets: Math.max(4, Math.floor(chartWidth / 14)),
      })
    : undefined;

  const plotSeries = useMemo<PlotSeries[]>(() => {
    const rows =
      bucketMs === undefined
        ? undefined
        : bucketSeries({ series: visible, from: fromMs, to: toMs, bucketMs });
    return visible.map((s) => {
      const style = styles.get(s.id);
      return {
        id: s.id,
        label: names.get(s.id) ?? s.name,
        color: style?.color ?? "hsl(var(--chart-1))",
        dash: style?.dash,
        points:
          rows === undefined
            ? toPlotPoints({ series: s })
            : rowsToPlotPoints({ rows, id: s.id }),
      };
    });
  }, [visible, styles, names, bucketMs, fromMs, toMs]);

  const integers = useMemo(() => allIntegers({ series: visible }), [visible]);
  const summary = useMemo(
    () => legendSummary({ series, bucketMs, from: fromMs, to: toMs }),
    [series, bucketMs, fromMs, toMs],
  );

  const thresholdSteps = useMemo(
    () =>
      options.thresholds.mode === "none" || options.thresholdDisplay === "off"
        ? []
        : options.thresholds.steps.toSorted((a, b) => a.value - b.value),
    [options.thresholds, options.thresholdDisplay],
  );
  const bands = useMemo<PlotBand[]>(
    () =>
      options.thresholdDisplay === "area"
        ? thresholdSteps.map((step, i) => ({
            from: step.value,
            to: thresholdSteps[i + 1]?.value ?? Number.POSITIVE_INFINITY,
            color: THRESHOLD_CSS[step.color],
          }))
        : [],
    [options.thresholdDisplay, thresholdSteps],
  );
  const lines = useMemo<PlotLine[]>(
    () =>
      options.thresholdDisplay === "line"
        ? thresholdSteps.map((step) => ({
            value: step.value,
            color: THRESHOLD_CSS[step.color],
            labelColor: THRESHOLD_TEXT_CSS[step.color],
          }))
        : [],
    [options.thresholdDisplay, thresholdSteps],
  );
  const thresholdValues = useMemo(
    () => thresholdSteps.map((s) => s.value),
    [thresholdSteps],
  );

  if (series.every((s) => s.points.length === 0)) {
    return (
      <PanelMessage
        icon={<LineChartIcon className="h-6 w-6" />}
        title="No data"
        description="Nothing was recorded in this time range."
      />
    );
  }

  const unit = options.unit === "none" ? series[0]?.unit : options.unit;
  const fmt = (v: number) =>
    formatValue({ value: v, unit, decimals: options.decimals });
  const legendItems: SeriesLegendItem[] = series.map((s) => {
    const style = styles.get(s.id);
    const rowUnit = options.unit === "none" ? s.unit : options.unit;
    return {
      id: s.id,
      label: names.get(s.id) ?? s.name,
      color: style?.color ?? "hsl(var(--chart-1))",
      dash: style?.dash,
      values: options.legendValues
        ? (summary.values.get(s.id) ?? [null, null, null]).map((v) =>
            formatValue({ value: v, unit: rowUnit, decimals: options.decimals }),
          )
        : undefined,
    };
  });
  const note = panelNote({ frames });
  // Whole rows only, more of them in a taller panel; "+N more" names the rest.
  const legendHeight =
    options.legend === "hidden" || vertical
      ? 0
      : legendHeightPx({
          count: series.length,
          rowPx,
          hasHeader: options.legendValues,
          panelHeightPx: height,
        });
  const contentHeight = height - (note === undefined ? 0 : PANEL_NOTE_PX);
  const chartHeight = Math.max(60, contentHeight - legendHeight);

  // Side-by-side bars thinner than ~5px are unreadable: stack them instead.
  const plotWidthPx = Math.max(20, chartWidth - 64);
  const slotPx =
    bucketMs === undefined
      ? 0
      : (plotWidthPx * bucketMs) / Math.max(1, toMs - fromMs);
  const stackBars =
    bars && visible.length > 1 && (slotPx * 0.72) / visible.length < 5;

  return (
    <div className="flex h-full w-full flex-col">
      <div
        className={cn("flex min-h-0 w-full flex-1", vertical ? "flex-row" : "flex-col")}
      >
        <MultiSeriesChart
          className={vertical ? "min-w-0 flex-1" : "min-w-0 shrink-0"}
          series={plotSeries}
          kind={options.style}
          stacked={options.stacked || stackBars}
          bucketMs={bucketMs}
          from={fromMs}
          to={toMs}
          yMin={options.min}
          yMax={options.max}
          includeValues={thresholdValues}
          integerTicks={integers}
          unit={unit}
          formatY={fmt}
          formatX={({ t, bucketMs: bucket }) =>
            bucket === undefined
              ? formatTimestamp(t)
              : formatTimeSpan({ from: t - bucket / 2, to: t + bucket / 2 })
          }
          bands={bands}
          lines={lines}
          lineWidth={options.lineWidth}
          fillOpacity={options.fillOpacity / 100}
          connectNulls={options.connectNulls}
          height={chartHeight}
          onRangeSelect={
            onTimeRangeChange
              ? ({ from, to }) =>
                  onTimeRangeChange({
                    from: new Date(from).toISOString(),
                    to: new Date(to).toISOString(),
                  })
              : undefined
          }
        />
        {options.legend !== "hidden" && (
          <SeriesLegend
            items={legendItems}
            hidden={hidden}
            onToggle={({ id, isolate }) =>
              setHidden((prev) =>
                nextHiddenSet({
                  hidden: prev,
                  allIds: series.map((s) => s.id),
                  id,
                  isolate,
                }),
              )
            }
            onShowAll={() => setHidden(new Set())}
            valueColumns={options.legendValues ? summary.columns : undefined}
            widthPx={vertical ? legendWidth : undefined}
            maxHeightPx={vertical ? contentHeight : legendHeight}
            filled={bars}
            className={
              vertical ? "shrink-0 border-l border-border pl-2" : "shrink-0"
            }
          />
        )}
      </div>
      {note !== undefined && <PanelNote>{note}</PanelNote>}
    </div>
  );
};
