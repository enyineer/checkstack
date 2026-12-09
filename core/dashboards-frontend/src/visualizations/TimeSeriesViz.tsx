import React, { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { LineChart as LineChartIcon } from "lucide-react";
import {
  collectSeries,
  type TimeSeries,
  type VisualizationProps,
} from "@checkstack/dashboards-common";
import { cn, usePerformance } from "@checkstack/ui";
import {
  formatTimeSpan,
  formatTimeTick,
  formatTimestamp,
  formatValue,
} from "../lib/format";
import { seriesColor } from "../lib/palette";
import { THRESHOLD_CSS } from "../lib/thresholds";
import {
  allIntegers,
  bucketSeries,
  legendSummary,
  niceBucketMs,
  type LegendSummary,
  toChartRows,
  uniqueSeriesIds,
  valueExtent,
} from "../lib/chart-data";
import {
  TimeSeriesOptionsSchema,
  parseOptions,
  type TimeSeriesOptions,
} from "../lib/viz-options";
import { PanelMessage } from "../components/option-fields";

const LEGEND_ROW_PX = 22;

interface LegendProps {
  series: TimeSeries[];
  colors: Map<string, string>;
  hidden: Set<string>;
  onToggle: (id: string, isolate: boolean) => void;
  options: TimeSeriesOptions;
  vertical: boolean;
  /** Pixel width when the legend sits beside the chart. */
  widthPx: number;
  summary: LegendSummary;
}

const Legend: React.FC<LegendProps> = ({
  series,
  colors,
  hidden,
  onToggle,
  options,
  vertical,
  widthPx,
  summary,
}) => {
  const fmt = (v: number | null, unit: string | undefined) =>
    formatValue({
      value: v,
      unit: options.unit === "none" ? unit : options.unit,
      decimals: options.decimals,
    });
  return (
    <div
      // The legend scrolls when there are many series: it must be reachable
      // by keyboard (axe: scrollable-region-focusable).
      tabIndex={0}
      role="group"
      aria-label="Series legend"
      className={cn(
        "min-h-0 overflow-auto text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        vertical ? "shrink-0 border-l border-border pl-2" : "max-h-24 pt-1",
      )}
      style={vertical ? { width: widthPx } : undefined}
    >
      <table className="w-full border-separate border-spacing-0">
        {options.legendValues && (
          <thead>
            <tr className="text-[10px] text-muted-foreground">
              <th className="text-left font-medium" />
              <th className="px-1.5 text-right font-medium">
                {summary.columns[0]}
              </th>
              <th className="px-1.5 text-right font-medium">
                {summary.columns[1]}
              </th>
              <th className="pl-1.5 text-right font-medium">
                {summary.columns[2]}
              </th>
            </tr>
          </thead>
        )}
        <tbody>
          {series.map((s) => {
            const off = hidden.has(s.id);
            return (
              <tr
                key={s.id}
                className={cn(
                  "cursor-pointer select-none hover:bg-accent/40",
                  off && "opacity-40",
                )}
                onClick={(e) =>
                  onToggle(s.id, !(e.metaKey || e.ctrlKey || e.shiftKey))
                }
                title="Click to isolate, Ctrl/⌘-click to toggle"
              >
                <td
                  className="max-w-0 truncate py-0.5 pr-2"
                  style={{ width: "100%" }}
                  title={s.name}
                >
                  <span
                    className="mr-1.5 inline-block h-[3px] w-3 align-middle"
                    style={{ background: colors.get(s.id) }}
                  />
                  <span className="align-middle text-foreground">{s.name}</span>
                </td>
                {options.legendValues &&
                  (summary.values.get(s.id) ?? [null, null, null]).map(
                    (v, i) => (
                      <td
                        key={summary.columns[i]}
                        className={cn(
                          "whitespace-nowrap text-right tabular-nums",
                          i === 2
                            ? "pl-1.5 text-foreground"
                            : "px-1.5 text-muted-foreground",
                        )}
                      >
                        {fmt(v, s.unit)}
                      </td>
                    ),
                  )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

/**
 * Multi-series time series: lines, areas or bars, optionally stacked, with a
 * value legend (click to isolate), shared tooltip, threshold lines/bands and
 * drag-to-zoom on the time axis.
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
  const { isLowPower } = usePerformance();
  const series = useMemo(
    () => uniqueSeriesIds({ series: collectSeries({ frames }) }),
    [frames],
  );
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const colors = useMemo(
    () => new Map(series.map((s, i) => [s.id, seriesColor(i)])),
    [series],
  );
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
  const rows = useMemo(
    () =>
      bucketMs === undefined
        ? toChartRows({ series: visible })
        : bucketSeries({ series: visible, from: fromMs, to: toMs, bucketMs }),
    [visible, bucketMs, fromMs, toMs],
  );
  const integers = useMemo(() => allIntegers({ series: visible }), [visible]);
  const extent = useMemo(() => valueExtent({ series: visible }), [visible]);
  const summary = useMemo(
    () => legendSummary({ series, bucketMs, from: fromMs, to: toMs }),
    [series, bucketMs, fromMs, toMs],
  );

  if (series.every((s) => s.points.length === 0)) {
    return (
      <PanelMessage
        icon={<LineChartIcon className="h-6 w-6" />}
        title="No data"
        description="No points in the selected time range."
      />
    );
  }

  const unit = options.unit === "none" ? series[0]?.unit : options.unit;
  const fmt = (v: number | null) =>
    formatValue({ value: v, unit, decimals: options.decimals });
  const legendHeight =
    options.legend === "hidden" || vertical
      ? 0
      : Math.min(
          96,
          (series.length + (options.legendValues ? 1 : 0)) * LEGEND_ROW_PX + 6,
        );
  const chartHeight = Math.max(60, height - legendHeight);
  const spanMs = timeRange.to.getTime() - timeRange.from.getTime();

  const thresholdSteps =
    options.thresholds.mode === "none" || options.thresholdDisplay === "off"
      ? []
      : options.thresholds.steps.toSorted((a, b) => a.value - b.value);
  const yMax =
    options.max ??
    (extent
      ? Math.max(extent.max, ...thresholdSteps.map((s) => s.value))
      : undefined);

  const toggle = (id: string, isolate: boolean) => {
    setHidden((prev) => {
      if (isolate) {
        const onlyThis = prev.size === series.length - 1 && !prev.has(id);
        return onlyThis
          ? new Set()
          : new Set(series.filter((s) => s.id !== id).map((s) => s.id));
      }
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const plotWidthPx = Math.max(20, chartWidth - 64);
  const slotPx =
    bucketMs === undefined
      ? 0
      : (plotWidthPx * bucketMs) / Math.max(1, toMs - fromMs);
  // Side-by-side bars thinner than ~5px are unreadable: stack them instead.
  const stackBars =
    bars && visible.length > 1 && (slotPx * 0.72) / visible.length < 5;
  const stackId = options.stacked || stackBars ? "stack" : undefined;
  // One bar per bucket (or a side-by-side group), with a visible gap.
  const barSize = Math.max(
    2,
    Math.floor(
      (slotPx * 0.72) / (stackId || visible.length === 0 ? 1 : visible.length),
    ),
  );
  const animate = !isLowPower && rows.length < 400;
  const fill = options.fillOpacity / 100;

  const zoomEnabled = onTimeRangeChange !== undefined;
  const labelToTime = (label: unknown): number | undefined => {
    const n = Number(label);
    return Number.isFinite(n) ? n : undefined;
  };

  return (
    <div
      className={cn("flex h-full w-full", vertical ? "flex-row" : "flex-col")}
    >
      <ComposedChart
        width={chartWidth}
        height={chartHeight}
        data={rows}
        margin={{ top: 6, right: 8, bottom: 0, left: 0 }}
        onMouseDown={(state) => {
          if (!zoomEnabled) return;
          const t = labelToTime(state?.activeLabel);
          if (t !== undefined) setDrag({ from: t, to: t });
        }}
        onMouseMove={(state) => {
          if (!drag) return;
          const t = labelToTime(state?.activeLabel);
          if (t !== undefined) setDrag({ from: drag.from, to: t });
        }}
        onMouseUp={() => {
          if (drag && onTimeRangeChange && Math.abs(drag.to - drag.from) > 0) {
            const from = Math.min(drag.from, drag.to);
            const to = Math.max(drag.from, drag.to);
            onTimeRangeChange({
              from: new Date(from).toISOString(),
              to: new Date(to).toISOString(),
            });
          }
          setDrag(null);
        }}
        onMouseLeave={() => setDrag(null)}
        style={{ cursor: zoomEnabled ? "crosshair" : undefined }}
      >
        <CartesianGrid
          stroke="hsl(var(--border))"
          strokeDasharray="2 4"
          vertical={false}
        />
        <XAxis
          dataKey="t"
          type="number"
          scale="time"
          domain={[timeRange.from.getTime(), timeRange.to.getTime()]}
          allowDataOverflow
          tickFormatter={(t: number) => formatTimeTick({ t, spanMs })}
          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          minTickGap={48}
          height={22}
        />
        <YAxis
          tickFormatter={(v: number) => fmt(v)}
          tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={56}
          allowDecimals={!integers}
          domain={[options.min ?? "auto", yMax ?? "auto"]}
          allowDataOverflow={
            options.min !== undefined || options.max !== undefined
          }
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{
            stroke: "hsl(var(--muted-foreground))",
            strokeDasharray: "3 3",
          }}
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const t = labelToTime(label);
            const items = payload
              .filter((p) => typeof p.value === "number")
              .toSorted((a, b) => Number(b.value) - Number(a.value));
            return (
              <div className="min-w-44 rounded-md border border-border bg-popover p-2 text-xs shadow-float">
                {t !== undefined && (
                  <p className="mb-1.5 font-medium text-foreground">
                    {bucketMs === undefined
                      ? formatTimestamp(t)
                      : formatTimeSpan({
                          from: t - bucketMs / 2,
                          to: t + bucketMs / 2,
                        })}
                  </p>
                )}
                <div className="space-y-0.5">
                  {items.slice(0, 12).map((p) => {
                    const s = series.find((x) => x.id === p.dataKey);
                    return (
                      <div
                        key={String(p.dataKey)}
                        className="flex items-center gap-2"
                      >
                        <span
                          className="h-2 w-2 shrink-0"
                          style={{ background: colors.get(String(p.dataKey)) }}
                        />
                        <span className="max-w-48 flex-1 truncate text-muted-foreground">
                          {s?.name ?? String(p.dataKey)}
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          {fmt(Number(p.value))}
                        </span>
                      </div>
                    );
                  })}
                  {items.length > 12 && (
                    <p className="pt-0.5 text-muted-foreground">
                      +{items.length - 12} more
                    </p>
                  )}
                </div>
              </div>
            );
          }}
        />
        {options.thresholdDisplay === "area" &&
          thresholdSteps.map((step, i) => (
            <ReferenceArea
              key={`ta-${step.value}`}
              y1={step.value}
              y2={thresholdSteps[i + 1]?.value ?? yMax}
              fill={THRESHOLD_CSS[step.color]}
              fillOpacity={0.08}
              ifOverflow="hidden"
            />
          ))}
        {options.thresholdDisplay === "line" &&
          thresholdSteps.map((step) => (
            <ReferenceLine
              key={`tl-${step.value}`}
              y={step.value}
              stroke={THRESHOLD_CSS[step.color]}
              strokeDasharray="4 4"
              strokeOpacity={0.8}
            />
          ))}
        {visible.map((s) => {
          const color = colors.get(s.id);
          if (options.style === "bars") {
            return (
              <Bar
                key={s.id}
                dataKey={s.id}
                name={s.name}
                fill={color}
                fillOpacity={0.85}
                stackId={stackId}
                isAnimationActive={animate}
                barSize={barSize}
                radius={stackId ? undefined : [2, 2, 0, 0]}
              />
            );
          }
          if (options.style === "area") {
            return (
              <Area
                key={s.id}
                dataKey={s.id}
                name={s.name}
                type="linear"
                stroke={color}
                strokeWidth={options.lineWidth}
                fill={color}
                fillOpacity={fill}
                stackId={stackId}
                connectNulls={options.connectNulls}
                dot={false}
                activeDot={{ r: 3 }}
                isAnimationActive={animate}
              />
            );
          }
          return (
            <Line
              key={s.id}
              dataKey={s.id}
              name={s.name}
              type="linear"
              stroke={color}
              strokeWidth={options.lineWidth}
              connectNulls={options.connectNulls}
              dot={false}
              activeDot={{ r: 3 }}
              isAnimationActive={animate}
            />
          );
        })}
        {drag && drag.from !== drag.to && (
          <ReferenceArea
            x1={Math.min(drag.from, drag.to)}
            x2={Math.max(drag.from, drag.to)}
            fill="hsl(var(--link))"
            fillOpacity={0.12}
            stroke="hsl(var(--link))"
            strokeOpacity={0.4}
          />
        )}
      </ComposedChart>
      {options.legend !== "hidden" && (
        <Legend
          series={series}
          colors={colors}
          hidden={hidden}
          onToggle={toggle}
          options={options}
          vertical={vertical}
          widthPx={legendWidth}
          summary={summary}
        />
      )}
    </div>
  );
};
