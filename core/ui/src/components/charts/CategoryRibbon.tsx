import React, { useMemo } from "react";
import { countLabel } from "@checkstack/common";
import { cn } from "../../utils";
import { summarizeCategories, type CategoryCell } from "./chart-math";
import { ChartNoData } from "./ChartNoData";
import { barSlots, groupNeighbours } from "./series-marks";
import { useBarBudget } from "./use-bar-budget";

export interface CategoryRibbonProps {
  /**
   * Cells oldest-first (left -> right), one per bucket/run, each carrying the
   * categorical value observed there (e.g. a text metric like "primary").
   */
  cells: ReadonlyArray<CategoryCell>;
  /**
   * The category rendered as "expected" (primary tone). When omitted, the
   * dominant category is used, so changes stand out automatically.
   */
  highlightCategory?: string;
  /** Bar height in px. Defaults to 16. */
  height?: number;
  /** Gap between cells in px. Defaults to 1. */
  gap?: number;
  /** Accessible label. Falls back to a generated dominance summary. */
  ariaLabel?: string;
  className?: string;
}

const MAX_BAR_PX = 24;
const RADIUS = 1.5;

/** One drawn cell: a run of neighbours when there is no room for each. */
export interface RibbonGroup {
  id: string;
  /** True when every cell in the group has the expected category. */
  matches: boolean;
  title: string;
}

/**
 * Merge neighbouring cells down to `max`. A changed value always wins its
 * group, and the title names every value inside, so nothing is dropped.
 */
export function mergeCategoryCells({
  cells,
  expected,
  max,
}: {
  cells: ReadonlyArray<CategoryCell>;
  expected: string | undefined;
  max: number;
}): RibbonGroup[] {
  return groupNeighbours({ items: cells, max }).flatMap(({ items }) => {
    const first = items[0];
    if (first === undefined) return [];
    const last = items.at(-1) ?? first;
    const { counts } = summarizeCategories({ cells: items });
    const names = Object.entries(counts)
      .map(([name, count]) => (items.length > 1 ? `${name} (${count})` : name))
      .join(", ");
    const range =
      first === last || !last.label ? first.label : `${first.label} - ${last.label}`;
    return [
      {
        id: first.id,
        matches: items.every((cell) => cell.category === expected),
        title: range ? `${range}: ${names}` : names,
      },
    ];
  });
}

/**
 * Categorical history ribbon: the heartbeat-strip treatment for text metrics.
 * Cells matching the highlight (or dominant) category render in the primary
 * tone; anything else renders in the warn tone so a changed value is instantly
 * visible without implying "down". Each cell exposes a `<title>` with the
 * actual value, and the whole ribbon carries a dominance summary, so state is
 * never conveyed by hue alone.
 */
export const CategoryRibbon: React.FC<CategoryRibbonProps> = ({
  cells,
  highlightCategory,
  height = 16,
  gap = 1,
  ariaLabel,
  className,
}) => {
  const summary = useMemo(() => summarizeCategories({ cells }), [cells]);
  const expected = highlightCategory ?? summary.dominant ?? undefined;
  const { ref, width, maxBars } = useBarBudget();
  const groups = useMemo(
    () => mergeCategoryCells({ cells, expected, max: maxBars }),
    [cells, expected, maxBars],
  );

  const changedCount =
    expected === undefined
      ? 0
      : summary.total - (summary.counts[expected] ?? 0);
  const description =
    ariaLabel ??
    (expected === undefined
      ? "Category history: no data."
      : `Category history: "${expected}" in ${summary.counts[expected] ?? 0} of ${countLabel({ count: summary.total, singular: "period" })}` +
        (changedCount > 0 ? `, ${changedCount} differing.` : "."));

  if (cells.length === 0) {
    return (
      <ChartNoData
        ariaLabel={ariaLabel ?? "Category history"}
        height={height}
        className={className}
      />
    );
  }

  const slots = barSlots({
    count: groups.length,
    width: width ?? 1,
    gap: groups.length > maxBars / 2 ? Math.min(gap, 1) : gap,
    maxBarPx: MAX_BAR_PX,
  });

  return (
    <div ref={ref} className={cn("w-full min-w-0", className)} style={{ height }}>
      {width !== null && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={description}
          className="block"
        >
          {groups.map((group, i) => (
            <rect
              key={group.id}
              x={slots.xOf(i) + slots.inset}
              y={0}
              width={slots.bar}
              height={height}
              rx={RADIUS}
              fill={
                group.matches ? "hsl(var(--primary))" : "hsl(var(--status-warn))"
              }
              fillOpacity={group.matches ? 0.85 : 1}
            >
              <title>{group.title}</title>
            </rect>
          ))}
        </svg>
      )}
    </div>
  );
};
