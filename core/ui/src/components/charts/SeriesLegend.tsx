import React, { useState } from "react";
import { countLabel } from "@checkstack/common";
import { cn } from "../../utils";
import { TableScroller } from "../TableScroller";
import { Popover, PopoverContent, PopoverTrigger } from "../Popover";
import { useMediaQuery } from "../step-editor/useMediaQuery";
import { SeriesSwatch } from "./SeriesSwatch";

/** One legend entry. */
export interface SeriesLegendItem {
  id: string;
  label: string;
  /** CSS colour of the series. */
  color: string;
  /** SVG `stroke-dasharray` of the series line (undefined = solid). */
  dash?: string;
  /** Preformatted value cells, one per `valueColumns` entry. */
  values?: ReadonlyArray<string>;
}

export interface SeriesLegendProps {
  items: ReadonlyArray<SeriesLegendItem>;
  /** Ids of the series currently hidden from the chart. */
  hidden: ReadonlySet<string>;
  /**
   * Called when an entry is activated. `isolate` is true for a plain click /
   * Enter / Space (show only this series) and false with Shift, Ctrl or
   * Command held (toggle just this series).
   */
  onToggle: (args: { id: string; isolate: boolean }) => void;
  /** Called by the "Show all" button, offered while something is hidden. */
  onShowAll?: () => void;
  /** Headings of the value columns, e.g. ["Mean", "Max", "Last"]. */
  valueColumns?: ReadonlyArray<string>;
  /** Fixed width in px when the legend sits beside the chart. */
  widthPx?: number;
  /**
   * The room there is, in px. Only whole rows are shown; the last one says how
   * many series are left ("+9 more") and opens the full list.
   */
  maxHeightPx?: number;
  /** The series are drawn as bars: swatches are squares. */
  filled?: boolean;
  className?: string;
}

/** Height of one legend row: 44px where a finger has to hit it. */
const ROW_PX = 24;
const TOUCH_ROW_PX = 44;
/** Height of the value-column headings. */
const HEADER_PX = 16;

/** The row height of the legend on this device (mouse or finger). */
export function useLegendRowPx(): number {
  const coarse = useMediaQuery({ query: "(pointer: coarse)", fallback: false });
  return coarse ? TOUCH_ROW_PX : ROW_PX;
}

/**
 * How many series rows a legend may show in `maxHeightPx`. When not all of them
 * fit, one row is kept for the "+N more" button, and there is always at least
 * one series beside it.
 */
export function visibleLegendRows({
  count,
  rowPx,
  maxHeightPx,
  hasHeader,
}: {
  count: number;
  rowPx: number;
  maxHeightPx: number | undefined;
  hasHeader: boolean;
}): number {
  if (maxHeightPx === undefined) return count;
  const room = Math.floor((maxHeightPx - (hasHeader ? HEADER_PX : 0)) / rowPx);
  return count <= room ? count : Math.min(count, Math.max(1, room - 1));
}

/**
 * The height to give a legend under a chart: all rows when they fit into
 * `share` of the panel, else as many whole rows as do (two at least).
 */
export function legendHeightPx({
  count,
  rowPx,
  hasHeader,
  panelHeightPx,
  share = 0.4,
}: {
  count: number;
  rowPx: number;
  hasHeader: boolean;
  panelHeightPx: number;
  share?: number;
}): number {
  const header = hasHeader ? HEADER_PX : 0;
  const room = Math.max(2, Math.floor((panelHeightPx * share - header) / rowPx));
  return header + Math.min(count, room) * rowPx;
}

/** The rows themselves; used inline and in the opened full list. */
const LegendTable: React.FC<
  Pick<SeriesLegendProps, "items" | "hidden" | "onToggle" | "valueColumns" | "filled"> & {
    rowPx: number;
  }
> = ({ items, hidden, onToggle, valueColumns, filled, rowPx }) => {
  const hint =
    "Show only this series. Hold Shift, Ctrl or Command to toggle it instead.";
  const hasValues = valueColumns !== undefined && valueColumns.length > 0;
  return (
    <TableScroller label="Series">
      <table className="w-full border-separate border-spacing-0">
        {hasValues && (
          <thead>
            <tr className="text-[10px] text-muted-foreground">
              <th scope="col" className="text-left font-medium">
                <span className="sr-only">Series</span>
              </th>
              {valueColumns.map((column) => (
                <th
                  key={column}
                  scope="col"
                  className="px-1.5 text-right font-medium"
                >
                  {column}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {items.map((item) => {
            const off = hidden.has(item.id);
            return (
              <tr key={item.id} className={cn(off && "opacity-50")}>
                <td className="max-w-0 py-0 pr-2" style={{ width: "100%" }}>
                  <button
                    type="button"
                    aria-pressed={!off}
                    title={hint}
                    onClick={(event) =>
                      onToggle({
                        id: item.id,
                        isolate: !(
                          event.metaKey ||
                          event.ctrlKey ||
                          event.shiftKey
                        ),
                      })
                    }
                    style={{ minHeight: rowPx }}
                    className="flex w-full min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <SeriesSwatch
                      color={item.color}
                      dash={item.dash}
                      filled={filled}
                    />
                    <span
                      className={cn(
                        "min-w-0 truncate text-foreground",
                        off && "line-through",
                      )}
                      title={item.label}
                    >
                      {item.label}
                    </span>
                  </button>
                </td>
                {hasValues &&
                  valueColumns.map((column, i) => (
                    <td
                      key={column}
                      className={cn(
                        "whitespace-nowrap px-1.5 text-right tabular-nums",
                        i === valueColumns.length - 1
                          ? "text-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {item.values?.[i] ?? "–"}
                    </td>
                  ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </TableScroller>
  );
};

/**
 * The shared series legend: a colour/dash swatch and name per series, with
 * optional value columns. Every entry is a real button (`aria-pressed` = the
 * series is shown), so the legend is operable by keyboard and screen reader:
 * Enter / Space shows only that series, Shift+Enter (or Ctrl/Command-click)
 * toggles it, and "Show all" restores the rest. With `maxHeightPx` it never cuts a
 * row or hides one without saying so: "+9 more" opens the whole list.
 */
export const SeriesLegend: React.FC<SeriesLegendProps> = ({
  items,
  hidden,
  onToggle,
  onShowAll,
  valueColumns,
  widthPx,
  maxHeightPx,
  filled = false,
  className,
}) => {
  const rowPx = useLegendRowPx();
  const [open, setOpen] = useState(false);
  const showAll = hidden.size > 0 && onShowAll !== undefined;
  const shown = visibleLegendRows({
    count: items.length,
    rowPx,
    maxHeightPx,
    hasHeader: valueColumns !== undefined && valueColumns.length > 0,
  });
  const more = items.length - shown;
  const linkClass =
    "rounded px-1 text-xs text-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const showAllButton = (
    <button
      type="button"
      onClick={onShowAll}
      style={{ minHeight: rowPx }}
      className={linkClass}
    >
      Show all {countLabel({ count: items.length, singular: "series", plural: "series" })}
    </button>
  );
  const table = { hidden, onToggle, valueColumns, filled, rowPx };
  return (
    <div
      role="group"
      aria-label="Series legend"
      className={cn("min-h-0 text-xs", className)}
      style={{ width: widthPx }}
    >
      {showAll && more === 0 && showAllButton}
      <LegendTable items={items.slice(0, shown)} {...table} />
      {more > 0 && (
        <div className="flex flex-wrap items-center gap-x-2">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                style={{ minHeight: rowPx }}
                className={linkClass}
                aria-label={`+${more} more series. Open the full list.`}
              >
                +{more} more
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              className="max-h-80 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-2 text-xs"
              aria-label="All series"
            >
              {showAll && showAllButton}
              <LegendTable items={items} {...table} />
            </PopoverContent>
          </Popover>
          {showAll && showAllButton}
        </div>
      )}
    </div>
  );
};
