import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { countLabel } from "@checkstack/common";
import { cn, focusRing, touchTarget, touchTargetHeight } from "../../utils";
import { usePerformance } from "../PerformanceProvider";
import { useMediaQuery } from "../step-editor/useMediaQuery";
import { StatusGlyph } from "../status/StatusGlyph";
import { VirtualList } from "../VirtualList";
import type { SeriesStyle } from "./chart-palette";
import { SeriesFill } from "./SeriesSwatch";
import {
  buildTraceTree,
  collectParentSpanIds,
  flattenVisibleRows,
  formatSpanDuration,
  serviceStyles,
  waterfallColumns,
  waterfallTicks,
  type WaterfallRow,
  type WaterfallSpan,
} from "./TraceWaterfall.logic";
import { useMeasuredWidth } from "./use-measured-width";

export type { WaterfallSpan, WaterfallSpanStatus } from "./TraceWaterfall.logic";

/** Steps without a service. */
const NO_SERVICE_STYLE = { color: "hsl(var(--muted-foreground))", dash: undefined };
const FAILED_STYLE = { color: "hsl(var(--destructive))", dash: undefined };

/** Width assumed until the waterfall is measured (before the first paint). */
const FALLBACK_WIDTH_PX = 720;
/** Fixed row height (px); keeps the virtualizer's estimate exact. */
const ROW_HEIGHT = 30;
/** A row on touch: its controls need 44 px. */
const TOUCH_ROW_HEIGHT = 44;
/** Per-depth indent of the name column, px. */
const INDENT_PX = 12;

export interface TraceWaterfallProps {
  /** Every span of ONE trace. Capped upstream at 2000 spans by the platform. */
  spans: ReadonlyArray<WaterfallSpan>;
  /** Called when a row is clicked (opens the span detail panel). */
  onSpanClick?: (spanId: string) => void;
  /** The currently selected span (emphasized + scrolled into view). */
  selectedSpanId?: string | null;
  /** Format a duration. Defaults to {@link formatSpanDuration}. */
  formatMs?: (ms: number) => string;
  /**
   * The most height the rows may take before they scroll. Defaults to
   * `max-h-[28rem]`. A short trace is only as high as its rows.
   */
  maxHeightClassName?: string;
  className?: string;
}

/**
 * Hierarchical span waterfall for a single distributed trace.
 *
 * Every span sits on ONE shared time axis (trace start to trace end), so a
 * bar's horizontal offset is when it ran and its width is how long it took -
 * the critical path reads straight off the chart. Subtrees collapse/expand from
 * the chevron; the visible nodes are flattened into a virtualized list, so a
 * 2000-span trace stays cheap to scroll and collapsing genuinely shortens the
 * windowed set. Every service has its own color, error spans are
 * tinted with the destructive token, and the selected row is emphasized. Motion
 * is gated behind `usePerformance().isLowPower`; bars scale to the container so
 * the page never scrolls horizontally.
 */
export const TraceWaterfall: React.FC<TraceWaterfallProps> = ({
  spans,
  onSpanClick,
  selectedSpanId,
  formatMs = formatSpanDuration,
  maxHeightClassName = "max-h-[28rem]",
  className,
}) => {
  const { isLowPower } = usePerformance();
  const { ref: measureRef, width } = useMeasuredWidth();
  const { template, lanePx } = waterfallColumns({ width: width ?? FALLBACK_WIDTH_PX });

  const tree = useMemo(() => buildTraceTree({ spans }), [spans]);
  const styles = useMemo(() => serviceStyles({ spans }), [spans]);
  const allParentIds = useMemo(
    () => collectParentSpanIds({ roots: tree.roots }),
    [tree],
  );
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const coarse = useMediaQuery({ query: "(pointer: coarse)", fallback: false });
  const rowHeight = coarse ? TOUCH_ROW_HEIGHT : ROW_HEIGHT;

  const rows = useMemo(
    () => flattenVisibleRows({ roots: tree.roots, collapsed }),
    [tree, collapsed],
  );

  const toggle = (spanId: string): void => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(spanId)) next.delete(spanId);
      else next.add(spanId);
      return next;
    });
  };

  const allCollapsed = allParentIds.length > 0 && collapsed.size >= allParentIds.length;
  const collapseAll = (): void => setCollapsed(new Set(allParentIds));
  const expandAll = (): void => setCollapsed(new Set());

  const selectedIndex = useMemo((): number | undefined => {
    if (!selectedSpanId) return;
    const idx = rows.findIndex((r) => r.spanId === selectedSpanId);
    return idx === -1 ? undefined : idx;
  }, [rows, selectedSpanId]);

  if (spans.length === 0) {
    return (
      <div
        role="img"
        aria-label="Trace waterfall: no steps"
        className={cn(
          "flex items-center justify-center rounded-[var(--radius)] border bg-card px-3 py-8 text-sm text-muted-foreground",
          className,
        )}
      >
        No steps in this trace
      </div>
    );
  }

  const ticks = waterfallTicks({ totalMs: tree.totalMs, lanePx, formatMs });

  return (
    <div
      ref={measureRef}
      className={cn(
        "flex flex-col overflow-hidden rounded-[var(--radius)] border bg-card",
        className,
      )}
      role="group"
      aria-label={`Trace waterfall, ${countLabel({ count: tree.spanCount, singular: "step" })} over ${formatMs(tree.totalMs)}`}
    >
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b px-3 py-1.5">
        <span className="text-xs text-muted-foreground tabular-nums">
          {countLabel({ count: tree.spanCount, singular: "step" })} · {formatMs(tree.totalMs)}
        </span>
        {allParentIds.length > 0 && (
          <button
            type="button"
            onClick={allCollapsed ? expandAll : collapseAll}
            className={cn(
              touchTarget,
              focusRing,
              "rounded-sm px-1.5 py-0.5 text-xs font-medium text-muted-foreground hover:bg-surface-inset hover:text-foreground",
            )}
          >
            {allCollapsed ? "Expand all" : "Collapse all"}
          </button>
        )}
      </div>

      {/* Time axis header (aligned to the bar lane via the shared grid). */}
      <div
        className="grid items-center border-b px-2 py-1"
        style={{ gridTemplateColumns: template }}
        aria-hidden
      >
        <span className="pl-1 text-xs font-medium text-muted-foreground">
          Step
        </span>
        <div className="relative mx-2 h-4">
          {ticks.map((t) => (
            <span
              key={t.fraction}
              className={cn(
                "absolute top-0 font-mono text-[10px] tabular-nums text-muted-foreground",
                t.fraction === 0 && "left-0",
                t.fraction === 1 && "right-0",
              )}
              style={
                t.fraction === 0 || t.fraction === 1
                  ? undefined
                  : { left: `${t.fraction * 100}%`, transform: "translateX(-50%)" }
              }
            >
              {t.label}
            </span>
          ))}
        </div>
        <span className="pr-1 text-right text-xs font-medium text-muted-foreground">
          Duration
        </span>
      </div>

      <VirtualList
        items={rows}
        getKey={({ item }) => item.spanId}
        estimateSize={() => rowHeight}
        scrollToIndex={selectedIndex}
        className={cn("min-h-0", maxHeightClassName)}
        renderItem={({ item }) => (
          <TraceWaterfallRow
            row={item}
            style={
              item.isError
                ? FAILED_STYLE
                : (styles.get(item.span.serviceName ?? "") ?? NO_SERVICE_STYLE)
            }
            template={template}
            selected={item.spanId === selectedSpanId}
            isLowPower={isLowPower}
            formatMs={formatMs}
            heightPx={rowHeight}
            onToggle={toggle}
            onSelect={onSpanClick}
          />
        )}
      />
    </div>
  );
};

interface TraceWaterfallRowProps {
  row: WaterfallRow;
  /** The look of the step's service; red when it failed. */
  style: Pick<SeriesStyle, "color" | "dash">;
  /** Grid columns shared with the axis header. */
  template: string;
  selected: boolean;
  isLowPower: boolean;
  formatMs: (ms: number) => string;
  heightPx: number;
  onToggle: (spanId: string) => void;
  onSelect?: (spanId: string) => void;
}

const TraceWaterfallRow: React.FC<TraceWaterfallRowProps> = ({
  row,
  style,
  template,
  selected,
  isLowPower,
  formatMs,
  heightPx,
  onToggle,
  onSelect,
}) => {
  return (
    // The row itself is NOT a control (it holds the expand button, and a
    // button must not contain another focusable control). Pointer users can
    // click anywhere on the row; keyboard and AT users get the span-name button.
    // clickable-ok: pointer shortcut; the span-name button is the keyboard path
    <div
      onClick={onSelect ? () => onSelect(row.spanId) : undefined}
      className={cn(
        "grid items-center border-b border-border/40 px-2 text-sm",
        onSelect && "cursor-pointer hover:bg-surface-inset",
        selected && "bg-[hsl(var(--primary)/0.1)] ring-1 ring-inset ring-[hsl(var(--primary)/0.4)]",
      )}
      style={{ gridTemplateColumns: template, height: heightPx }}
    >
      {/* Name column: indent + chevron + service dot + name/service. */}
      <div
        className="flex min-w-0 items-center gap-1"
        style={{ paddingLeft: row.depth * INDENT_PX }}
      >
        {row.hasChildren ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(row.spanId);
            }}
            aria-label={row.collapsed ? "Expand" : "Collapse"}
            aria-expanded={!row.collapsed}
            className={cn(
              touchTarget,
              focusRing,
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-surface-inset hover:text-foreground",
            )}
          >
            {row.collapsed ? (
              <ChevronRight className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        ) : (
          <span className={cn(touchTarget, "h-6 w-6 shrink-0")} aria-hidden />
        )}
        <span
          className="h-2.5 w-1 shrink-0 rounded-sm"
          style={{ backgroundColor: style.color }}
          aria-hidden
        />
        {/* a failed step has the status sign, never only the red */}
        {row.isError && (
          <StatusGlyph status="down" size={10} label="Failed" className="shrink-0" />
        )}
        {onSelect ? (
          <button
            type="button"
            aria-pressed={selected}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(row.spanId);
            }}
            className={cn(touchTargetHeight, focusRing, "min-w-0 truncate rounded-sm text-left")}
          >
          <span
            className={cn(
              "truncate font-medium",
              row.isError ? "text-destructive" : "text-foreground",
            )}
          >
            {row.span.name}
          </span>
          {row.span.serviceName && (
            <span className="ml-1.5 truncate text-xs text-muted-foreground">
              {row.span.serviceName}
            </span>
          )}
          </button>
        ) : (
          <span className="min-w-0 truncate">
          <span
            className={cn(
              "truncate font-medium",
              row.isError ? "text-destructive" : "text-foreground",
            )}
          >
            {row.span.name}
          </span>
          {row.span.serviceName && (
            <span className="ml-1.5 truncate text-xs text-muted-foreground">
              {row.span.serviceName}
            </span>
          )}
          </span>
        )}
      </div>

      {/* Bar lane on the shared time axis. */}
      <div className="relative mx-2 h-[14px] rounded-[var(--radius)] bg-[hsl(var(--surface-inset))]">
        <span
          className={cn(
            "absolute top-0 h-[14px] overflow-hidden rounded-[var(--radius)]",
            !isLowPower && "transition-[width] duration-200",
          )}
          style={{
            left: `${row.leftFraction * 100}%`,
            width: `${row.widthFraction * 100}%`,
            minWidth: "2px",
            maxWidth: "100%",
          }}
        >
          <SeriesFill color={style.color} dash={style.dash} />
        </span>
      </div>

      {/* Duration column. */}
      <span
        className={cn(
          "pr-1 text-right font-mono text-xs tabular-nums",
          row.isError ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {formatMs(row.span.durationMs)}
      </span>
    </div>
  );
};
