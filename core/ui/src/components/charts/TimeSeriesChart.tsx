import React, { useMemo } from "react";
import { cn } from "../../utils";
import { formatMetricUnitValue } from "../../formatting/metric-unit";
import {
  formatChartTimestamp,
  timeZoneLabel,
} from "../../formatting/time-zone";
import { useTimeZonePreference } from "../../hooks/useTimeZonePreference";
import {
  dedupeTickLabels,
  formatTickNumber,
  niceTicks,
  timeTicks,
} from "./chart-axis";
import {
  extentOf,
  projectSeries,
  scaleLinear,
  toAreaPaths,
  toPolylineSegments,
  type Range,
  type SeriesPoint,
} from "./chart-math";
import { ChartTooltip, type ChartTooltipRow } from "./ChartTooltip";
import { useBandHover } from "./use-band-hover";
import { useMeasuredWidth } from "./use-measured-width";

/** A named series rendered on the chart. */
export interface TimeSeries {
  /** Stable id, used for keys. */
  id: string;
  /** Human label for the accessible description + legend. */
  label: string;
  /** Points, oldest first. Nulls draw a gap (no false connecting line). */
  points: ReadonlyArray<SeriesPoint>;
}

/** An optional shaded "healthy band" welded to the y-axis. */
export interface HealthyBand {
  /** Lower bound of the band in data units. */
  from: number;
  /** Upper bound of the band in data units. */
  to: number;
}

/** A dashed horizontal reference line, e.g. an SLO target. */
export interface ReferenceLineSpec {
  /** Y value in data units. */
  value: number;
  /** Short label drawn at the right edge. */
  label?: string;
  /** Token tone of the line. Defaults to `warn`. */
  tone?: "warn" | "down" | "muted";
}

export interface TimeSeriesChartProps {
  /**
   * The focal series (p50): drawn as a filled area + solid line using the
   * flat cobalt (chart-1) line over a 10% area tint.
   */
  primary: TimeSeries;
  /**
   * Optional secondary series (p95): drawn as a dashed line only (no fill), so
   * the layering reads p50-area under a p95 envelope.
   */
  secondary?: TimeSeries;
  /** Optional shaded healthy band. */
  healthyBand?: HealthyBand;
  /** Optional dashed reference line (SLO target). */
  referenceLine?: ReferenceLineSpec;
  /**
   * Format a y value for axis ticks AND the tooltip (e.g. `formatMetricUnitValue`
   * for an `x-chart-unit`). Defaults to step-aware decimals on the axis and a
   * magnitude-aware number in the tooltip.
   */
  formatY?: (value: number) => string;
  /**
   * Format a y value in the TOOLTIP only, when it needs more precision than the
   * axis (e.g. 99.987% in the tooltip over 99.99% ticks). Defaults to `formatY`.
   */
  formatTooltipY?: (value: number) => string;
  /** Format an x (ms epoch) for the hover tooltip. Defaults to "MMM d, HH:mm ZONE" in the user's time zone. */
  formatX?: (x: number) => string;
  /** Target number of y intervals (the nice ticks land on 3-6). Defaults to 4. */
  yTicks?: number;
  /**
   * Include zero in the y-axis. Defaults to true (latency-style charts); pass
   * false for values that live far from zero (e.g. a 99.2-99.9% availability).
   * Negative data is never clipped either way.
   */
  zeroFloor?: boolean;
  /** Whole-number y ticks only (counts of things; never "0.5 occurrences"). */
  integerTicks?: boolean;
  /**
   * Hard upper bound of the y axis, in data units. Pass 100 for a percentage
   * or 1 for a ratio: the axis ends exactly there instead of at the next
   * round tick (no "120%" on an availability chart).
   */
  maxValue?: number;
  /** Pixel height. Width is always responsive (100%). Defaults to 220. */
  height?: number;
  /** Accessible label. Falls back to a generated summary. */
  ariaLabel?: string;
  className?: string;
}

/**
 * Fallback viewBox width used only before the first width measurement. The
 * SVG is not rendered until the container is measured, so this value never
 * reaches the screen - geometry is always drawn at 1 viewBox unit = 1 CSS px
 * (see {@link useMeasuredWidth}), which keeps axis text unstretched.
 */
const FALLBACK_VIEW_W = 720;
const AXIS_GUTTER = 44;
const PAD_TOP = 12;
const PAD_BOTTOM = 22;
/** Approximate px per x tick label, used to cap the time-axis tick count. */
const X_TICK_PX = 84;

/**
 * The theme variables are bare HSL triples ("5 75% 43.9%"), so every use as an
 * SVG paint MUST be wrapped in `hsl(...)`: a bare `var(--x)` is an invalid
 * colour (no line, black label). Guarded by `chart-colors.guard.test.ts`.
 */
export const toneVar: Record<NonNullable<ReferenceLineSpec["tone"]>, string> = {
  warn: "hsl(var(--warning))",
  down: "hsl(var(--destructive))",
  muted: "hsl(var(--muted-foreground))",
};

/**
 * Honest time-series chart: a p50 flat-tint area + line layered under an
 * optional dashed p95 envelope, with low-contrast gridlines, an optional shaded
 * healthy band and a dashed SLO reference line. Token-driven, light/dark, and
 * responsive in width: the geometry is projected into the container's REAL
 * pixel width (re-measured on resize), so axis text and line weights render
 * undistorted at every size, and the SVG only appears once that width is known
 * (the fixed-height wrapper reserves the space - no layout shift).
 *
 * Honesty: every series is drawn with literal straight segments between raw
 * buckets (no `monotone` spline), so a spike reads as a spike. Smoothing is
 * never applied here; aggregate-only smoothing belongs upstream in the data.
 *
 * Drawn from `reviews/design/pro-console` (p50/p95 layering, dashed SLO line,
 * low-contrast grid) + `reviews/design/calm-premium` (shaded healthy band) +
 * `reviews/design/expressive`/`adaptive-saas`.
 */
export const TimeSeriesChart: React.FC<TimeSeriesChartProps> = ({
  primary,
  secondary,
  healthyBand,
  referenceLine,
  formatY,
  formatTooltipY,
  formatX = (x) => formatChartTimestamp({ t: x }),
  yTicks = 4,
  zeroFloor = true,
  integerTicks = false,
  maxValue,
  height = 220,
  ariaLabel,
  className,
}) => {

  // Re-derive the time axis when the user changes their display time zone.
  const timeZone = useTimeZonePreference();

  // Draw at the container's real pixel width so nothing is stretched. Until
  // the first measurement lands the SVG stays unrendered (the wrapper reserves
  // the height), then geometry is projected 1:1 into CSS pixels.
  const { ref: measureRef, width: measuredWidth } = useMeasuredWidth();
  const viewW = measuredWidth ?? FALLBACK_VIEW_W;

  const geom = useMemo(() => {
    const all = [primary.points, secondary?.points].filter(
      (p): p is ReadonlyArray<SeriesPoint> => p !== undefined,
    );

    const xExtent = extentOf({
      series: all.map((pts) => pts.map((p) => ({ x: 0, y: p.x }))),
    });
    const rawY = extentOf({ series: all, includeZero: zeroFloor });
    if (xExtent === null || rawY === null) return null;

    const xDomain: Range = { min: xExtent.min, max: xExtent.max };
    // Include band + reference line in the y extent so they never clip.
    let yLo = rawY.min;
    let yHi = rawY.max;
    if (healthyBand) {
      yLo = Math.min(yLo, healthyBand.from);
      yHi = Math.max(yHi, healthyBand.to);
    }
    if (referenceLine) {
      yLo = Math.min(yLo, referenceLine.value);
      yHi = Math.max(yHi, referenceLine.value);
    }
    // Round-number ticks; the domain extends to the first/last tick so the
    // data never kisses the plot edge and gridlines sit on round values.
    const axis = niceTicks({
      min: yLo,
      max: yHi,
      count: yTicks,
      integer: integerTicks,
      ceiling: maxValue,
    });
    const yDomain = axis.domain;

    const box = {
      left: AXIS_GUTTER,
      top: PAD_TOP,
      width: Math.max(viewW - AXIS_GUTTER, 1),
      height: height - PAD_TOP - PAD_BOTTOM,
    };
    const baselineY = box.top + box.height;

    const primaryProjected = projectSeries({
      points: primary.points,
      xDomain,
      yDomain,
      box,
    });
    const secondaryProjected = secondary
      ? projectSeries({ points: secondary.points, xDomain, yDomain, box })
      : [];

    const yFor = (value: number) =>
      scaleLinear({
        value,
        domain: yDomain,
        range: { min: box.top + box.height, max: box.top },
      });

    const yTickMarks = dedupeTickLabels(
      axis.ticks.map((value) => ({
        value,
        y: yFor(value),
        label: formatY
          ? formatY(value)
          : formatTickNumber({ value, step: axis.step }),
      })),
    );

    const xTickMarks = timeTicks({
      from: xDomain.min,
      to: xDomain.max,
      maxTicks: Math.max(2, Math.floor(box.width / X_TICK_PX)),
      preference: timeZone,
    }).map((tick) => ({
      ...tick,
      x: scaleLinear({
        value: tick.t,
        domain: xDomain,
        range: { min: box.left, max: box.left + box.width },
      }),
    }));

    return {
      box,
      baselineY,
      areaPaths: toAreaPaths({ projected: primaryProjected, baselineY }),
      primarySegments: toPolylineSegments({ projected: primaryProjected }),
      secondarySegments: toPolylineSegments({ projected: secondaryProjected }),
      primaryProjected,
      secondaryProjected,
      yTickMarks,
      xTickMarks,
      zoneLabel: timeZoneLabel({
        t: (xDomain.min + xDomain.max) / 2,
        preference: timeZone,
      }),
      primaryDots: isolatedPoints({ projected: primaryProjected }),
      secondaryDots: isolatedPoints({ projected: secondaryProjected }),
      bandTop: healthyBand ? yFor(healthyBand.to) : null,
      bandBottom: healthyBand ? yFor(healthyBand.from) : null,
      refY: referenceLine ? yFor(referenceLine.value) : null,
    };
  }, [
    primary,
    secondary,
    healthyBand,
    referenceLine,
    height,
    yTicks,
    zeroFloor,
    integerTicks,
    maxValue,
    viewW,
    formatY,
    timeZone,
  ]);

  const description = useMemo(() => {
    if (ariaLabel) return ariaLabel;
    const parts = [primary.label];
    if (secondary) parts.push(secondary.label);
    if (referenceLine?.label) parts.push(`reference ${referenceLine.label}`);
    return `Time series chart of ${parts.join(", ")}`;
  }, [ariaLabel, primary.label, secondary, referenceLine]);

  // Hover hit-testing against each point's ACTUAL projected position (as a
  // fraction of the full width) so unevenly spaced series - e.g. buckets
  // around a data gap - snap to the temporally nearest point and the tooltip
  // anchors exactly where the crosshair is.
  const hoverPositions = useMemo(
    () =>
      geom === null
        ? []
        : geom.primaryProjected.map((p) => (p === null ? null : p.cx / viewW)),
    [geom, viewW],
  );
  const { hoverIndex, containerRef, containerProps, tooltipStyle, tooltipClassName } =
    useBandHover({
      count: primary.points.length,
      positions: hoverPositions,
    });

  if (geom === null) {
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

  // Hover: the point under the cursor plus its tooltip rows. A null-valued
  // point still shows the timestamp with an em-dash value so gaps are honest.
  const hoveredPoint = hoverIndex === null ? undefined : primary.points[hoverIndex];
  const hoverMarker =
    hoverIndex === null ? null : geom.primaryProjected[hoverIndex] ?? null;
  const formatValue = (value: number) => {
    const formatter = formatTooltipY ?? formatY;
    return formatter ? formatter(value) : formatMetricUnitValue({ value });
  };
  const tooltipRows: ChartTooltipRow[] = [];
  if (hoveredPoint !== undefined) {
    tooltipRows.push({
      id: primary.id,
      label: primary.label,
      value: hoveredPoint.y === null ? "–" : formatValue(hoveredPoint.y),
      tone: "primary",
    });
    if (secondary && hoverIndex !== null) {
      const secondaryPoint = secondary.points[hoverIndex];
      if (secondaryPoint !== undefined) {
        tooltipRows.push({
          id: secondary.id,
          label: secondary.label,
          value: secondaryPoint.y === null ? "–" : formatValue(secondaryPoint.y),
          tone: "muted",
        });
      }
    }
  }

  const legend = secondary ? (
      <ul className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-0.5 w-4"
            style={{ background: "hsl(var(--chart-1))" }}
          />
          {primary.label}
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block w-4 border-t-2 border-dotted"
            style={{ borderColor: "hsl(var(--muted-ink))" }}
          />
          {secondary.label}
        </li>
      </ul>
  ) : null;

  const body = (
    <div
      ref={(el) => {
        containerRef.current = el;
        measureRef(el);
      }}
      {...containerProps}
      className={cn("relative", legend === null && className)}
      style={{ height }}
    >
    {/* Rendered only once the real width is known: the wrapper's fixed height
        reserves the space, so the chart appearing causes no layout shift and
        is never drawn at a wrong (stretched) scale. */}
    {measuredWidth !== null && (
    <svg
      width="100%"
      height={height}
      viewBox={`0 0 ${viewW} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={description}
      className="block"
    >

      {/* shaded healthy band */}
      {geom.bandTop !== null && geom.bandBottom !== null && (
        <rect
          x={geom.box.left}
          y={geom.bandTop}
          width={geom.box.width}
          height={Math.max(0, geom.bandBottom - geom.bandTop)}
          fill="hsl(var(--status-ok))"
          fillOpacity={0.08}
        />
      )}

      {/* low-contrast gridlines + y tick labels */}
      <g>
        {geom.yTickMarks.map((t) => (
          <g key={t.value}>
            <line
              x1={geom.box.left}
              y1={t.y}
              x2={geom.box.left + geom.box.width}
              y2={t.y}
              stroke="hsl(var(--grid-line))"
              strokeWidth={1}
            />
            <text
              x={geom.box.left - 6}
              y={t.y + 3}
              textAnchor="end"
              fontSize={10}
              fill="hsl(var(--muted-foreground))"
            >
              {t.label}
            </text>
          </g>
        ))}
      </g>

      {/* time axis: round local-time ticks (the tooltip shows the exact time) */}
      <g>
        {geom.xTickMarks.map((t) => {
          const nearLeft = t.x < geom.box.left + 18;
          const nearRight = t.x > geom.box.left + geom.box.width - 18;
          return (
            <g key={t.t}>
              <line
                x1={t.x}
                y1={geom.baselineY}
                x2={t.x}
                y2={geom.baselineY + 3}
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
      </g>

      {/* axis title: the zone the time ticks are in */}
      <text
        x={geom.box.left - 6}
        y={height - 4}
        textAnchor="end"
        fontSize={10}
        fill="hsl(var(--muted-foreground))"
      >
        {geom.zoneLabel}
      </text>

      {/* dashed reference line (e.g. SLO target) */}
      {geom.refY !== null && referenceLine && (
        <g>
          <line
            x1={geom.box.left}
            y1={geom.refY}
            x2={geom.box.left + geom.box.width}
            y2={geom.refY}
            stroke={toneVar[referenceLine.tone ?? "warn"]}
            strokeWidth={1}
            strokeDasharray="4 4"
            opacity={0.7}
          />
        </g>
      )}

      {/* p50 area (focal): a flat 10% tint of the series colour, no gradient */}
      {geom.areaPaths.map((d, i) => (
        <path
          key={`area-${i}`}
          d={d}
          fill="hsl(var(--chart-1))"
          fillOpacity={0.1}
        />
      ))}

      {/* p95 dashed envelope (no fill) */}
      {geom.secondarySegments.map((points, i) => (
        <polyline
          key={`sec-${i}`}
          points={points}
          fill="none"
          stroke="hsl(var(--muted-ink))"
          strokeWidth={2}
          strokeOpacity={0.75}
          strokeDasharray="2 4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}

      {/* p50 solid line on top */}
      {geom.primarySegments.map((points, i) => (
        <polyline
          key={`pri-${i}`}
          points={points}
          fill="none"
          stroke="hsl(var(--chart-1))"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}

      {/* a lone point between gaps has no segment: draw it as a dot */}
      {geom.secondaryDots.map((d) => (
        <circle
          key={`sdot-${d.cx}`}
          cx={d.cx}
          cy={d.cy}
          r={2.5}
          fill="hsl(var(--muted-ink))"
          fillOpacity={0.75}
        />
      ))}
      {geom.primaryDots.map((d) => (
        <circle
          key={`pdot-${d.cx}`}
          cx={d.cx}
          cy={d.cy}
          r={3}
          fill="hsl(var(--chart-1))"
        />
      ))}

      {/* reference label on top of the series, with a halo so a line running
          along the target never makes it unreadable */}
      {geom.refY !== null && referenceLine?.label && (
        <text
          x={geom.box.left + geom.box.width - 2}
          y={Math.max(geom.box.top + 9, geom.refY - 4)}
          textAnchor="end"
          fontSize={10}
          fill={toneVar[referenceLine.tone ?? "warn"]}
          stroke="hsl(var(--card))"
          strokeWidth={3}
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {referenceLine.label}
        </text>
      )}

      {/* hover crosshair + point marker */}
      {hoverMarker !== null && (
        <g pointerEvents="none">
          <line
            x1={hoverMarker.cx}
            y1={geom.box.top}
            x2={hoverMarker.cx}
            y2={geom.baselineY}
            stroke="hsl(var(--muted-foreground))"
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.5}
          />
          <circle
            cx={hoverMarker.cx}
            cy={hoverMarker.cy}
            r={3.5}
            fill="hsl(var(--chart-1))"
            stroke="hsl(var(--background))"
            strokeWidth={1.5}
          />
        </g>
      )}
    </svg>
    )}

    {hoveredPoint !== undefined && tooltipRows.length > 0 && (
      <div
        className={cn(
          "pointer-events-none absolute top-2 z-10 -translate-x-1/2",
          tooltipClassName,
        )}
        style={tooltipStyle}
      >
        <ChartTooltip title={formatX(hoveredPoint.x)} rows={tooltipRows} />
      </div>
    )}
    </div>
  );

  // Legend only for >1 series; without it the sized wrapper is the root so the
  // height contract (and layout reservation) stays a single element.
  if (legend === null) return body;
  return (
    <div className={className}>
      {legend}
      {body}
    </div>
  );
};

/**
 * Points with no neighbour on either side (a single sample between gaps, or a
 * one-point series): they have no polyline segment, so they are drawn as dots.
 */
function isolatedPoints({
  projected,
}: {
  projected: ReadonlyArray<{ cx: number; cy: number } | null>;
}): Array<{ cx: number; cy: number }> {
  const dots: Array<{ cx: number; cy: number }> = [];
  for (const [i, p] of projected.entries()) {
    if (p === null) continue;
    const prev = projected[i - 1] ?? null;
    const next = projected[i + 1] ?? null;
    if (prev === null && next === null) dots.push(p);
  }
  return dots;
}
