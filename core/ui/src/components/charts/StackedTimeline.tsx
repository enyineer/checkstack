import React, { useMemo } from "react";
import { countLabel } from "@checkstack/common";
import { cn } from "../../utils";
import {
  formatChartTimeSpan,
  formatZonedClock,
  formatZonedMonthDay,
  getTimeZonePreference,
  resolveIntlZone,
  timeZoneLabel,
  type TimeZonePreference,
} from "../../formatting/time-zone";
import { useTimeZonePreference } from "../../hooks/useTimeZonePreference";
import { usePerformance } from "../PerformanceProvider";
import {
  downsampleStacked,
  stackFractions,
  type StackTone,
  type StackedBar,
  type StackedBucket,
} from "./chart-math";
import { ChartNoData } from "./ChartNoData";
import { ChartTooltip, type ChartTooltipRow } from "./ChartTooltip";
import { barSlots } from "./series-marks";
import { useBandHover } from "./use-band-hover";
import { useBarBudget } from "./use-bar-budget";

const toneFill: Record<StackTone, string> = {
  success: "hsl(var(--status-ok))",
  warning: "hsl(var(--status-warn))",
  danger: "hsl(var(--status-down))",
  muted: "hsl(var(--status-unknown))",
};

const DEFAULT_TONE_LABELS: Record<StackTone, string> = {
  success: "Passed",
  warning: "Degraded",
  danger: "Failed",
  muted: "Unknown",
};

export interface StackedTimelineTooltipContent {
  title?: string;
  rows: ChartTooltipRow[];
  footer?: string;
}

export interface StackedTimelineProps {
  /** Buckets oldest-first. Adjacent buckets are grouped down to `maxBars`. */
  buckets: ReadonlyArray<StackedBucket>;
  /**
   * What is counted, in the singular ("run", "line"). It names the highest bar
   * and the total in the tooltip, so a bar height always means something.
   */
  unit: string;
  /** Chart height in px (excluding the label rows). Defaults to 96. */
  height?: number;
  /**
   * Maximum bars rendered after downsampling. Defaults to 60; a narrow chart
   * draws fewer, at least 3px each.
   */
  maxBars?: number;
  /** Human labels per tone for tooltips/titles. Defaults to health wording. */
  toneLabels?: Partial<Record<StackTone, string>>;
  /** Override the hover tooltip content for a bar. */
  buildTooltip?: (bar: StackedBar) => StackedTimelineTooltipContent;
  /**
   * Show a legend of the layers present in the data (colour alone must not
   * carry the meaning). Defaults to true; it only renders when more than one
   * layer has data, since a single layer is named by the chart's own label.
   */
  showLegend?: boolean;
  /** Accessible label describing what the timeline shows. */
  ariaLabel: string;
  className?: string;
}

const DAY_MS = 86_400_000;

/**
 * Tooltip title for a bar, in the user's display time zone: day-or-longer
 * buckets show dates only (a "00:00 - 00:00" time span is noise), shorter ones
 * the time span with its zone.
 */
export function formatBucketSpan({
  start,
  end,
  preference = getTimeZonePreference(),
}: {
  start: number;
  end: number;
  preference?: TimeZonePreference;
}): string {
  if (end - start < DAY_MS) {
    return formatChartTimeSpan({ from: start, to: end, preference });
  }
  const zone = resolveIntlZone({ preference });
  const first = formatZonedMonthDay({ t: start, zone });
  const last = formatZonedMonthDay({ t: end - 1, zone });
  return first === last ? first : `${first} - ${last}`;
}

/** Below this width the middle label would run into its neighbours. */
const MIDDLE_LABEL_MIN_PX = 360;

/**
 * The labels under the bars: start, middle (when it fits) and end, dates for
 * daily bars, date and time when the window crosses a day, time otherwise.
 */
export function bucketAxisLabels({
  bars,
  width,
  preference,
}: {
  bars: ReadonlyArray<{ start: number; end: number }>;
  width: number;
  preference: TimeZonePreference;
}): string[] {
  const first = bars[0];
  const last = bars.at(-1);
  if (first === undefined || last === undefined) return [];
  const zone = resolveIntlZone({ preference });
  const daily = first.end - first.start >= DAY_MS;
  const day = (t: number) => formatZonedMonthDay({ t, zone });
  const crossesDay = day(first.start) !== day(last.end - 1);
  const label = (t: number): string => {
    if (daily) return day(t);
    const clock = formatZonedClock({ t, zone });
    return crossesDay ? `${day(t)}, ${clock}` : clock;
  };
  const middle = bars[Math.floor(bars.length / 2)];
  return [
    label(first.start),
    ...(bars.length > 2 && middle && width >= MIDDLE_LABEL_MIN_PX
      ? [label(middle.start)]
      : []),
    daily ? label(last.end - 1) : label(last.end),
  ];
}

const MAX_BAR_PX = 40;
const BAR_RADIUS = 1;
/** Card-coloured gap between the layers of one bar. */
const LAYER_GAP = 1;

/**
 * Stacked status-count columns over time: one bar per (grouped) bucket, layered
 * bottom-up with the colorblind-safe status triad, scaled to the busiest
 * bucket. Hovering a bar shows the shared `ChartTooltip`; each layer also
 * carries a `<title>` so counts are reachable without hover-tracking. Bars are
 * literal counts — no smoothing, no normalization unless the data itself is.
 */
export const StackedTimeline: React.FC<StackedTimelineProps> = ({
  buckets,
  unit,
  height = 96,
  maxBars = 60,
  toneLabels,
  buildTooltip,
  showLegend = true,
  ariaLabel,
  className,
}) => {
  const { isLowPower } = usePerformance();

  const timeZone = useTimeZonePreference();
  const { ref: measureRef, width, maxBars: fitting } = useBarBudget();

  const bars = useMemo(
    () => downsampleStacked({ buckets, maxBars: Math.min(maxBars, fitting) }),
    [buckets, maxBars, fitting],
  );
  const maxTotal = useMemo(() => {
    let max = 0;
    for (const bar of bars) max = Math.max(max, bar.total);
    return max;
  }, [bars]);

  const labels: Record<StackTone, string> = {
    ...DEFAULT_TONE_LABELS,
    ...toneLabels,
  };

  const { hoverIndex, containerRef, containerProps, tooltipStyle, tooltipClassName } =
    useBandHover({ count: bars.length });

  const defaultTooltip = (bar: StackedBar): StackedTimelineTooltipContent => ({
    title: formatBucketSpan({
      start: bar.start,
      end: bar.end,
      preference: timeZone,
    }),
    rows: (Object.keys(toneFill) as StackTone[])
      .filter((tone) => (bar.counts[tone] ?? 0) > 0)
      .map((tone) => ({
        id: tone,
        label: labels[tone],
        value: String(bar.counts[tone] ?? 0),
        tone,
      })),
    footer: countLabel({ count: bar.total, singular: unit }),
  });

  const presentTones = useMemo(
    () =>
      (Object.keys(toneFill) as StackTone[]).filter((tone) =>
        bars.some((bar) => (bar.counts[tone] ?? 0) > 0),
      ),
    [bars],
  );

  if (bars.length === 0 || maxTotal === 0) {
    return (
      <ChartNoData ariaLabel={ariaLabel} height={height} className={className} />
    );
  }

  const peak = countLabel({ count: maxTotal, singular: unit });
  const slots = barSlots({
    count: bars.length,
    width: width ?? 1,
    maxBarPx: MAX_BAR_PX,
  });
  const hoveredBar = hoverIndex === null ? undefined : bars[hoverIndex];
  const tooltipContent =
    hoveredBar === undefined
      ? undefined
      : (buildTooltip ?? defaultTooltip)(hoveredBar);

  return (
    <div className={cn("relative", className)}>
      {/* the scale: the top edge of the plot is the highest bar */}
      <p className="mb-0.5 border-b border-dashed border-border text-[10px] leading-4 text-muted-foreground">
        Highest: {peak}
      </p>
      <div
        ref={(el) => {
          containerRef.current = el;
          measureRef(el);
        }}
        {...containerProps}
        style={{ height }}
      >
        {/* Drawn in real pixels once the width is known; the fixed height keeps
            the space, so nothing moves. */}
        {width !== null && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`${ariaLabel}. Highest: ${peak}.`}
            className={cn(
              "block",
              !isLowPower && "animate-in fade-in duration-300",
            )}
          >
            {/* hovered-band highlight behind the bar */}
            {hoverIndex !== null && (
              <rect
                x={slots.xOf(hoverIndex)}
                y={0}
                width={slots.slot}
                height={height}
                fill="hsl(var(--muted))"
              />
            )}
            {bars.map((bar, i) => {
              const barHeight = (bar.total / maxTotal) * height;
              const segments = stackFractions({ counts: bar.counts });
              const x = slots.xOf(i) + slots.inset;
              return (
                <g key={bar.start}>
                  {segments.map((seg, layer) => {
                    // y0/y1 stack bottom-up; SVG y grows downward.
                    const full = (seg.y1 - seg.y0) * barHeight;
                    const gap = layer > 0 && full > 3 ? LAYER_GAP : 0;
                    // At least 1px: one failed run among thousands stays visible.
                    const segHeight = Math.max(1, full - gap);
                    const segTop = Math.max(
                      0,
                      Math.min(height - seg.y1 * barHeight, height - segHeight),
                    );
                    const count = bar.counts[seg.tone] ?? 0;
                    return (
                      <rect
                        key={seg.tone}
                        x={x}
                        y={segTop}
                        width={slots.bar}
                        height={segHeight}
                        rx={BAR_RADIUS}
                        fill={toneFill[seg.tone]}
                      >
                        <title>{`${labels[seg.tone]}: ${count}`}</title>
                      </rect>
                    );
                  })}
                </g>
              );
            })}
          </svg>
        )}
      </div>

      {/* tick labels as HTML: start, middle when it fits, end and the zone */}
      <div className="mt-1 flex justify-between gap-2 text-[10px] leading-none text-muted-foreground">
        {bucketAxisLabels({ bars, width: width ?? 0, preference: timeZone }).map(
          (label, i, all) => (
            <span key={`${i}-${label}`} className="whitespace-nowrap">
              {i === all.length - 1
                ? `${label} ${timeZoneLabel({ t: bars[0].start, preference: timeZone })}`
                : label}
            </span>
          ),
        )}
      </div>

      {showLegend && presentTones.length > 1 && (
        <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {presentTones.map((tone) => (
            <li key={tone} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-sm"
                style={{ backgroundColor: toneFill[tone] }}
              />
              {labels[tone]}
            </li>
          ))}
        </ul>
      )}

      {tooltipContent && (
        <div
          className={cn(
            "pointer-events-none absolute top-6 z-10 -translate-x-1/2",
            tooltipClassName,
          )}
          style={tooltipStyle}
        >
          <ChartTooltip
            title={tooltipContent.title}
            rows={tooltipContent.rows}
            footer={tooltipContent.footer}
          />
        </div>
      )}
    </div>
  );
};
