import React from "react";
import { countLabel } from "@checkstack/common";
import { cn } from "../../utils";
import { TableScroller } from "../TableScroller";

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
  /** Cap the height (px) and scroll when there are many series. */
  maxHeightPx?: number;
  className?: string;
}

/** A line swatch that shows the series' dash pattern. */
const Swatch: React.FC<{ color: string; dash?: string }> = ({ color, dash }) => (
  <svg
    width={16}
    height={8}
    viewBox="0 0 16 8"
    aria-hidden="true"
    className="shrink-0"
  >
    <line
      x1={0}
      y1={4}
      x2={16}
      y2={4}
      stroke={color}
      strokeWidth={3}
      strokeDasharray={dash}
    />
  </svg>
);

/**
 * The shared series legend: a colour/dash swatch and name per series, with
 * optional value columns. Every entry is a real button (`aria-pressed` = the
 * series is shown), so the legend is operable by keyboard and screen reader:
 * Enter / Space shows only that series, Shift+Enter (or Ctrl/Command-click)
 * toggles it, and "Show all" restores the rest.
 */
export const SeriesLegend: React.FC<SeriesLegendProps> = ({
  items,
  hidden,
  onToggle,
  onShowAll,
  valueColumns,
  widthPx,
  maxHeightPx,
  className,
}) => {
  const hint =
    "Show only this series. Hold Shift, Ctrl or Command to toggle it instead.";
  const hasValues = valueColumns !== undefined && valueColumns.length > 0;
  return (
    <div
      role="group"
      aria-label="Series legend"
      className={cn("min-h-0 overflow-auto text-xs", className)}
      style={{ width: widthPx, maxHeight: maxHeightPx }}
    >
      {hidden.size > 0 && onShowAll && (
        <button
          type="button"
          onClick={onShowAll}
          className="mb-0.5 min-h-6 rounded px-1 text-[11px] text-link underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show all {countLabel({ count: items.length, singular: "series", plural: "series" })}
        </button>
      )}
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
                    className="flex w-full min-w-0 items-center gap-1.5 rounded min-h-6 px-1 py-0.5 text-left hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Swatch color={item.color} dash={item.dash} />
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
    </div>
  );
};
