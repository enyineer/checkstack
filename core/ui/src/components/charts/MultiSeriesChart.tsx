import React, { useId, useMemo, useRef, useState } from "react";
import { countLabel } from "@checkstack/common";
import { cn } from "../../utils";
import { formatMetricUnitValue } from "../../formatting/metric-unit";
import {
  formatChartTimestamp,
  timeZoneLabel,
} from "../../formatting/time-zone";
import { useTimeZonePreference } from "../../hooks/useTimeZonePreference";
import { usePerformance } from "../PerformanceProvider";
import {
  dedupeTickLabels,
  formatTickNumber,
  niceTicks,
  timeTicks,
} from "./chart-axis";
import {
  extentOf,
  scaleLinear,
  type Range,
  type SeriesPoint,
} from "./chart-math";
import { ChartTooltip, type ChartTooltipRow } from "./ChartTooltip";
import {
  bandPath,
  barsPath,
  downsampleM4,
  linePath,
  nearestSortedIndex,
  stackSeries,
  unionXs,
  valueAt,
  type BandPoint,
  type PixelBar,
  type PixelPoint,
  type StackedSlot,
} from "./multi-series.logic";
import { useMeasuredWidth } from "./use-measured-width";

/** One series of a {@link MultiSeriesChart}, already styled by the caller. */
export interface PlotSeries {
  id: string;
  label: string;
  /** Points, oldest first. Nulls draw a gap. */
  points: ReadonlyArray<SeriesPoint>;
  /** CSS colour (a chart token, see `chart-palette.ts`). */
  color: string;
  /** SVG `stroke-dasharray` for line/area outlines. */
  dash?: string;
}

/** A shaded horizontal band, e.g. a threshold zone. */
export interface PlotBand {
  from: number;
  to: number;
  color: string;
}

/** A dashed horizontal line, e.g. a threshold. */
export interface PlotLine {
  value: number;
  color: string;
}

export interface MultiSeriesChartProps {
  /** The series to draw (already filtered by the legend). */
  series: ReadonlyArray<PlotSeries>;
  kind?: "line" | "area" | "bars";
  /** Stack areas / bars on top of each other. Ignored for lines. */
  stacked?: boolean;
  /**
   * Bucket width in ms (bars only): every point is a bucket CENTRE and bars
   * are as wide as a bucket (minus a gap).
   */
  bucketMs?: number;
  /** Visible time range (ms epoch). */
  from: number;
  to: number;
  /** Fixed y bounds; otherwise nice bounds around the data (zero included). */
  yMin?: number;
  yMax?: number;
  /** Extra values the y range must cover (thresholds). */
  includeValues?: ReadonlyArray<number>;
  integerTicks?: boolean;
  /** Y value for axis ticks and the tooltip. */
  formatY?: (value: number) => string;
  /** Tooltip-only y value formatter (more precise than the axis). */
  formatTooltipY?: (value: number) => string;
  /** Tooltip title for a hovered time (a bucket centre when `bucketMs` is set). */
  formatX?: (args: { t: number; bucketMs: number | undefined }) => string;
  bands?: ReadonlyArray<PlotBand>;
  lines?: ReadonlyArray<PlotLine>;
  /** Stroke width in px for line / area outlines. Defaults to 2. */
  lineWidth?: number;
  /** Area fill opacity 0-1. Defaults to 0.18. */
  fillOpacity?: number;
  /** Join points across gaps instead of breaking the line. */
  connectNulls?: boolean;
  height?: number;
  /** Drag-select a time range; the callback receives the selected range. */
  onRangeSelect?: (range: { from: number; to: number }) => void;
  ariaLabel?: string;
  className?: string;
}

const PAD_TOP = 8;
const PAD_BOTTOM = 22;
const PAD_RIGHT = 8;
const X_TICK_PX = 84;
const MAX_TOOLTIP_ROWS = 12;
/** Pixels the pointer must travel before a drag counts as a selection. */
const MIN_DRAG_PX = 6;

interface RenderedSeries {
  id: string;
  color: string;
  dash: string | undefined;
  line: string | null;
  area: string | null;
  bars: string | null;
}

/**
 * Multi-series time chart: lines, areas or bars (optionally stacked) for any
 * number of series on one shared axis. Round y ticks (`niceTicks`), round time
 * ticks in the user's display time zone, threshold bands and lines, a hover
 * crosshair with a tooltip listing every series sorted by value, and optional
 * drag-to-zoom.
 *
 * Cost does not grow with the data: each series is ONE `<path>` (bars too),
 * series far denser than the plot's pixel columns are decimated (M4, spikes
 * survive), and hover is a binary search - no per-point React elements.
 * Pair it with `SeriesLegend` for toggling series.
 */
export const MultiSeriesChart: React.FC<MultiSeriesChartProps> = ({
  series,
  kind = "line",
  stacked = false,
  bucketMs,
  from,
  to,
  yMin,
  yMax,
  includeValues,
  integerTicks = false,
  formatY,
  formatTooltipY,
  formatX = ({ t }) => formatChartTimestamp({ t, seconds: true }),
  bands,
  lines,
  lineWidth = 2,
  fillOpacity = 0.18,
  connectNulls = false,
  height = 220,
  onRangeSelect,
  ariaLabel,
  className,
}) => {
  const timeZone = useTimeZonePreference();
  const { isLowPower } = usePerformance();
  const clipId = useId();
  const { ref: measureRef, width: measuredWidth } = useMeasuredWidth();
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const viewW = measuredWidth ?? 0;

  const xs = useMemo(() => unionXs({ series }), [series]);
  const doStack = stacked && kind !== "line";
  const stackMap = useMemo(
    () => (doStack ? stackSeries({ series, xs }) : null),
    [doStack, series, xs],
  );

  const model = useMemo(() => {
    // ---- y domain
    let extent: Range | null;
    if (stackMap === null) {
      extent = extentOf({
        series: series.map((s) => s.points),
        includeZero: true,
      });
    } else {
      let lo = 0;
      let hi = 0;
      let any = false;
      for (const slots of stackMap.values()) {
        for (const slot of slots) {
          if (slot === null) continue;
          any = true;
          lo = Math.min(lo, slot.y0, slot.y1);
          hi = Math.max(hi, slot.y0, slot.y1);
        }
      }
      extent = any ? { min: lo, max: hi } : null;
    }
    if (extent === null) return null;
    let lo = yMin ?? extent.min;
    let hi = yMax ?? extent.max;
    for (const v of includeValues ?? []) {
      if (yMin === undefined) lo = Math.min(lo, v);
      if (yMax === undefined) hi = Math.max(hi, v);
    }
    const axis = niceTicks({
      min: lo,
      max: Math.max(hi, lo),
      count: height >= 200 ? 5 : 4,
      integer: integerTicks,
    });
    const domain: Range = {
      min: yMin ?? axis.domain.min,
      max: yMax ?? axis.domain.max,
    };
    if (domain.max <= domain.min) domain.max = domain.min + 1;
    const tickValues = axis.ticks.filter(
      (v) => v >= domain.min - 1e-9 && v <= domain.max + 1e-9,
    );

    // ---- gutter from the widest y label
    const labels = tickValues.map((value) =>
      formatY
        ? formatY(value)
        : formatTickNumber({ value, step: axis.step }),
    );
    const widest = Math.max(1, ...labels.map((l) => l.length));
    const gutter = Math.min(84, Math.max(36, widest * 6 + 12));
    const box = {
      left: gutter,
      top: PAD_TOP,
      width: Math.max(viewW - gutter - PAD_RIGHT, 1),
      height: Math.max(height - PAD_TOP - PAD_BOTTOM, 1),
    };
    const yFor = (value: number) =>
      scaleLinear({
        value,
        domain,
        range: { min: box.top + box.height, max: box.top },
      });
    const xFor = (t: number) =>
      scaleLinear({
        value: t,
        domain: { min: from, max: to },
        range: { min: box.left, max: box.left + box.width },
      });
    const baseline = yFor(Math.min(Math.max(0, domain.min), domain.max));

    const yTickMarks = dedupeTickLabels(
      tickValues.map((value, i) => ({
        value,
        y: yFor(value),
        label: labels[i] ?? "",
      })),
    );
    const xTickMarks = timeTicks({
      from,
      to,
      maxTicks: Math.max(2, Math.floor(box.width / X_TICK_PX)),
      preference: timeZone,
    }).map((tick) => ({ ...tick, x: xFor(tick.t) }));

    // ---- geometry per series
    const columns = Math.max(
      8,
      Math.floor(box.width / (isLowPower ? 4 : 2)),
    );
    const slotPx =
      bucketMs === undefined ? 0 : (box.width * bucketMs) / Math.max(1, to - from);
    const rendered: RenderedSeries[] = series.map((s, seriesIndex) => {
      const out: RenderedSeries = {
        id: s.id,
        color: s.color,
        dash: s.dash,
        line: null,
        area: null,
        bars: null,
      };
      if (kind === "bars") {
        const group = Math.max(2, slotPx * 0.72);
        const each = stackMap === null ? group / Math.max(1, series.length) : group;
        const offset =
          stackMap === null
            ? (seriesIndex - (series.length - 1) / 2) * each
            : 0;
        const bars: PixelBar[] = [];
        if (stackMap === null) {
          for (const p of s.points) {
            if (p.y === null || !Number.isFinite(p.y)) continue;
            bars.push({
              cx: xFor(p.x) + offset,
              width: Math.max(1, each - (series.length > 1 ? 1 : 0)),
              top: yFor(p.y),
              bottom: baseline,
            });
          }
        } else {
          for (const slot of stackMap.get(s.id) ?? []) {
            if (slot === null) continue;
            bars.push({
              cx: xFor(slot.x),
              width: each,
              top: yFor(slot.y1),
              bottom: yFor(slot.y0),
            });
          }
        }
        out.bars = barsPath({ bars });
        return out;
      }

      if (stackMap !== null) {
        const slots: Array<StackedSlot | null> = stackMap.get(s.id) ?? [];
        const bandPoints: Array<BandPoint | null> = slots.map((slot) =>
          slot === null
            ? null
            : { cx: xFor(slot.x), upper: yFor(slot.y1), lower: yFor(slot.y0) },
        );
        out.area = bandPath({ projected: bandPoints });
        out.line = linePath({
          projected: bandPoints.map((b) =>
            b === null ? null : { cx: b.cx, cy: b.upper },
          ),
        });
        return out;
      }

      let points: ReadonlyArray<SeriesPoint> = s.points;
      if (connectNulls) {
        points = points.filter((p) => p.y !== null && Number.isFinite(p.y));
      }
      points = downsampleM4({ points, columns });
      const projected: Array<PixelPoint | null> = points.map((p) =>
        p.y === null || !Number.isFinite(p.y)
          ? null
          : { cx: xFor(p.x), cy: yFor(p.y) },
      );
      out.line = linePath({ projected });
      if (kind === "area") {
        out.area = bandPath({
          projected: projected.map((p) =>
            p === null ? null : { cx: p.cx, upper: p.cy, lower: baseline },
          ),
        });
      }
      return out;
    });

    return {
      box,
      baseline,
      domain,
      yFor,
      xFor,
      yTickMarks,
      xTickMarks,
      rendered,
      slotPx,
      zoneLabel: timeZoneLabel({ t: (from + to) / 2, preference: timeZone }),
      bandRects: (bands ?? []).map((b) => {
        const top = yFor(Math.min(b.to, domain.max));
        const bottom = yFor(Math.max(b.from, domain.min));
        return { top, height: Math.max(0, bottom - top), color: b.color };
      }),
      lineMarks: (lines ?? [])
        .filter((l) => l.value >= domain.min && l.value <= domain.max)
        .map((l) => ({ y: yFor(l.value), color: l.color })),
    };
  }, [
    series,
    stackMap,
    kind,
    bucketMs,
    from,
    to,
    yMin,
    yMax,
    includeValues,
    integerTicks,
    formatY,
    height,
    viewW,
    timeZone,
    isLowPower,
    connectNulls,
    bands,
    lines,
  ]);

  const description =
    ariaLabel ??
    `${kind === "bars" ? "Bar" : kind === "area" ? "Area" : "Line"} chart of ${countLabel({ count: series.length, singular: "series", plural: "series" })}: ${series
      .slice(0, 5)
      .map((s) => s.label)
      .join(", ")}${series.length > 5 ? ` and ${series.length - 5} more` : ""}`;

  if (model === null) {
    return (
      <div
        role="img"
        aria-label={`${description}: no data`}
        className={cn(
          "flex items-center justify-center rounded-lg bg-[hsl(var(--surface-inset))] text-sm text-muted-foreground",
          className,
        )}
        style={{ height }}
      >
        No data
      </div>
    );
  }

  const { box } = model;
  const tToPx = model.xFor;
  const pxToT = (px: number) =>
    from + ((px - box.left) / box.width) * (to - from);
  const inPlot = (px: number) => px >= box.left && px <= box.left + box.width;

  const handleMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = wrapperRef.current;
    if (el === null) return;
    const px = event.clientX - el.getBoundingClientRect().left;
    if (drag !== null) {
      setDrag({ a: drag.a, b: Math.min(Math.max(px, box.left), box.left + box.width) });
      return;
    }
    if (!inPlot(px)) {
      setHoverX(null);
      return;
    }
    const index = nearestSortedIndex({ sorted: xs, value: pxToT(px) });
    setHoverX(index < 0 ? null : xs[index]);
  };
  const handleDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onRangeSelect || event.button !== 0) return;
    const el = wrapperRef.current;
    if (el === null) return;
    const px = event.clientX - el.getBoundingClientRect().left;
    if (inPlot(px)) {
      setDrag({ a: px, b: px });
      setHoverX(null);
    }
  };
  const handleUp = () => {
    if (drag !== null && onRangeSelect && Math.abs(drag.b - drag.a) >= MIN_DRAG_PX) {
      const [lo, hi] = [Math.min(drag.a, drag.b), Math.max(drag.a, drag.b)];
      onRangeSelect({ from: Math.round(pxToT(lo)), to: Math.round(pxToT(hi)) });
    }
    setDrag(null);
  };
  const handleLeave = () => {
    setHoverX(null);
    setDrag(null);
  };

  // ---- tooltip rows for the hovered x
  const formatValue = (value: number) => {
    const formatter = formatTooltipY ?? formatY;
    return formatter ? formatter(value) : formatMetricUnitValue({ value });
  };
  let tooltip: React.ReactNode = null;
  const hoverMarks: Array<{ cy: number; color: string }> = [];
  if (hoverX !== null && drag === null) {
    const entries: Array<{ s: PlotSeries; value: number }> = [];
    let total = 0;
    for (const s of series) {
      const v = valueAt({ points: s.points, x: hoverX });
      if (typeof v !== "number") continue;
      entries.push({ s, value: v });
      total += v;
      if (kind !== "bars") {
        const slot =
          stackMap === null
            ? null
            : (stackMap.get(s.id) ?? [])[nearestSortedIndex({ sorted: xs, value: hoverX })];
        hoverMarks.push({
          cy: model.yFor(slot ? slot.y1 : v),
          color: s.color,
        });
      }
    }
    entries.sort((a, b) => b.value - a.value);
    const rows: ChartTooltipRow[] = entries
      .slice(0, MAX_TOOLTIP_ROWS)
      .map(({ s, value }) => ({
        id: s.id,
        label: s.label,
        value: formatValue(value),
        color: s.color,
      }));
    if (rows.length > 0) {
      const cx = tToPx(hoverX);
      const flip = cx > box.left + box.width * 0.55;
      tooltip = (
        <div
          className="pointer-events-none absolute top-2 z-10"
          style={{
            left: cx,
            transform: flip ? "translateX(calc(-100% - 10px))" : "translateX(10px)",
          }}
        >
          <ChartTooltip
            title={formatX({ t: hoverX, bucketMs })}
            rows={rows}
            footer={
              entries.length > MAX_TOOLTIP_ROWS
                ? `+${entries.length - MAX_TOOLTIP_ROWS} more${doStack ? `, total ${formatValue(total)}` : ""}`
                : doStack && entries.length > 1
                  ? `Total ${formatValue(total)}`
                  : undefined
            }
          />
        </div>
      );
    }
  }

  return (
    <div
      ref={(el) => {
        wrapperRef.current = el;
        measureRef(el);
      }}
      className={cn("relative select-none", className)}
      style={{ height, cursor: onRangeSelect ? "crosshair" : undefined }}
      onMouseMove={handleMove}
      onMouseDown={handleDown}
      onMouseUp={handleUp}
      onMouseLeave={handleLeave}
    >
      {measuredWidth !== null && (
        <svg
          width={viewW}
          height={height}
          viewBox={`0 0 ${viewW} ${height}`}
          role="img"
          aria-label={description}
          className="block"
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={box.left}
                y={box.top}
                width={box.width}
                height={box.height}
              />
            </clipPath>
          </defs>

          {/* threshold bands */}
          <g clipPath={`url(#${clipId})`}>
            {model.bandRects.map((b, i) => (
              <rect
                key={`band-${i}`}
                x={box.left}
                y={b.top}
                width={box.width}
                height={b.height}
                fill={b.color}
                fillOpacity={0.08}
              />
            ))}
          </g>

          {/* gridlines + y labels */}
          {model.yTickMarks.map((t) => (
            <g key={t.value}>
              <line
                x1={box.left}
                y1={t.y}
                x2={box.left + box.width}
                y2={t.y}
                stroke="hsl(var(--grid-line))"
                strokeWidth={1}
              />
              <text
                x={box.left - 6}
                y={t.y + 3}
                textAnchor="end"
                fontSize={10}
                fill="hsl(var(--muted-foreground))"
              >
                {t.label}
              </text>
            </g>
          ))}

          {/* time axis (ticks in the user's display zone) + zone title */}
          {model.xTickMarks.map((t) => {
            const nearLeft = t.x < box.left + 18;
            const nearRight = t.x > box.left + box.width - 18;
            return (
              <g key={t.t}>
                <line
                  x1={t.x}
                  y1={box.top + box.height}
                  x2={t.x}
                  y2={box.top + box.height + 3}
                  stroke="hsl(var(--grid-line))"
                  strokeWidth={1}
                />
                <text
                  x={t.x}
                  y={height - 4}
                  textAnchor={nearLeft ? "start" : nearRight ? "end" : "middle"}
                  fontSize={10}
                  fill="hsl(var(--muted-foreground))"
                >
                  {t.label}
                </text>
              </g>
            );
          })}
          <text
            x={box.left - 6}
            y={height - 4}
            textAnchor="end"
            fontSize={10}
            fill="hsl(var(--muted-foreground))"
          >
            {model.zoneLabel}
          </text>

          {/* threshold lines */}
          {model.lineMarks.map((l, i) => (
            <line
              key={`tl-${i}`}
              x1={box.left}
              y1={l.y}
              x2={box.left + box.width}
              y2={l.y}
              stroke={l.color}
              strokeWidth={1}
              strokeDasharray="4 4"
              strokeOpacity={0.8}
            />
          ))}

          {/* hovered bucket highlight (bars) */}
          {kind === "bars" && hoverX !== null && drag === null && (
            <rect
              x={tToPx(hoverX) - Math.max(2, model.slotPx) / 2}
              y={box.top}
              width={Math.max(2, model.slotPx)}
              height={box.height}
              fill="hsl(var(--foreground))"
              fillOpacity={0.06}
            />
          )}

          {/* series: one path each */}
          <g clipPath={`url(#${clipId})`}>
            {model.rendered.map((s) => (
              <g key={s.id}>
                {s.area && (
                  <path d={s.area} fill={s.color} fillOpacity={fillOpacity} />
                )}
                {s.bars && (
                  <path d={s.bars} fill={s.color} fillOpacity={0.85} />
                )}
                {s.line && (
                  <path
                    d={s.line}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={lineWidth}
                    strokeDasharray={s.dash}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            ))}
          </g>

          {/* hover crosshair + point markers */}
          {hoverX !== null && drag === null && (
            <g pointerEvents="none">
              <line
                x1={tToPx(hoverX)}
                y1={box.top}
                x2={tToPx(hoverX)}
                y2={box.top + box.height}
                stroke="hsl(var(--muted-foreground))"
                strokeWidth={1}
                strokeDasharray="3 3"
                opacity={0.6}
              />
              {hoverMarks.slice(0, MAX_TOOLTIP_ROWS).map((m, i) => (
                <circle
                  key={i}
                  cx={tToPx(hoverX)}
                  cy={m.cy}
                  r={3}
                  fill={m.color}
                  stroke="hsl(var(--background))"
                  strokeWidth={1.5}
                />
              ))}
            </g>
          )}

          {/* drag selection */}
          {drag !== null && Math.abs(drag.b - drag.a) > 1 && (
            <rect
              x={Math.min(drag.a, drag.b)}
              y={box.top}
              width={Math.abs(drag.b - drag.a)}
              height={box.height}
              fill="hsl(var(--link))"
              fillOpacity={0.12}
              stroke="hsl(var(--link))"
              strokeOpacity={0.4}
              pointerEvents="none"
            />
          )}
        </svg>
      )}
      {tooltip}
    </div>
  );
};
