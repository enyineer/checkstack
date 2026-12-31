import * as React from "react";
import {
  CARDS_BELOW_PX,
  listLayouts,
  pickLayout,
  type LayoutColumn,
  type ListLayout,
} from "./table-layout.logic";

/** Marks the name cell, so the layout sees when it gets too narrow to read. */
export const NAME_CELL_ATTRIBUTE = "data-list-name";

/** What the drawn table takes away from its list, in px. */
function measuredNeed({
  root,
  width,
  nameWidth,
}: {
  root: HTMLElement;
  width: number;
  nameWidth: number;
}): number {
  const table = root.querySelector("table");
  if (!table) return 0;
  const box = table.parentElement ?? table;
  const overflow = Math.max(0, table.scrollWidth - box.clientWidth);
  const name = table.querySelector<HTMLElement>(`th[${NAME_CELL_ATTRIBUTE}]`);
  const squeezed = name ? Math.max(0, nameWidth - name.offsetWidth) : 0;
  // A fraction of a pixel is rounding, not a missing column.
  const missing = Math.max(overflow, squeezed);
  return missing > 1 ? width + missing : 0;
}

/**
 * Chooses the {@link ListLayout} of a list from the width of the list itself,
 * and corrects it from what the drawn table really needs. It runs before the
 * browser paints, so a layout that does not fit is never seen.
 */
export function useListLayout({
  columns,
  nameWidth = 0,
  rows,
  rowSet,
}: {
  columns: readonly LayoutColumn[];
  /** The narrowest readable name column, in px. */
  nameWidth?: number;
  /** The rows on screen; new rows are measured again. */
  rows: unknown;
  /**
   * Which rows these are, whatever their order or values. What a table needed
   * for other rows says nothing: a long name on page 1 must not keep page 2
   * narrow. The same rows with new values keep it, so a refresh does not draw
   * the list anew under a person's hands.
   */
  rowSet: string;
}): { ref: React.RefObject<HTMLDivElement | null>; layout: ListLayout } {
  const ref = React.useRef<HTMLDivElement>(null);
  const measured = React.useRef(new Map<number, number>());

  const key = columns
    .map((column) => `${column.id}:${column.width ?? ""}:${column.priority ?? ""}`)
    .join("|");
  const layouts = React.useMemo(
    () => listLayouts({ columns }),
    // The key says everything the layouts read from the columns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  // A phone starts with cards instead of drawing a table it throws away.
  const [index, setIndex] = React.useState(() =>
    window.innerWidth < CARDS_BELOW_PX ? layouts.length - 1 : 0,
  );
  const current = Math.min(index, layouts.length - 1);

  const update = React.useCallback(() => {
    const root = ref.current;
    const width = root?.clientWidth ?? 0;
    // Hidden (an inactive tab): keep the layout until there is a width.
    if (!root || width === 0) return;
    if (layouts[current]?.kind === "table") {
      const need = measuredNeed({ root, width, nameWidth });
      if (need > (measured.current.get(current) ?? 0)) measured.current.set(current, need);
    }
    setIndex(pickLayout({ layouts, width, measured: measured.current, current }));
  }, [layouts, current, nameWidth]);

  React.useLayoutEffect(() => {
    measured.current = new Map();
  }, [layouts, rowSet]);

  React.useLayoutEffect(() => {
    update();
  }, [update, rows]);

  React.useLayoutEffect(() => {
    const root = ref.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => update());
    observer.observe(root);
    const table = root.querySelector("table");
    if (table) observer.observe(table);
    return () => observer.disconnect();
  }, [update, rows]);

  return { ref, layout: layouts[current] ?? { kind: "table", hidden: [], needs: 0 } };
}
