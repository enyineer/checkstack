/**
 * Pure rules for how a list fits its own width. No DOM, unit-tested directly.
 *
 * A list never scrolls sideways. It starts with every column, then gives up
 * the low-priority ones, then the medium ones, and becomes cards when the rest
 * does not fit or when it is narrower than {@link CARDS_BELOW_PX}.
 */

/** Which columns go first when the table gets narrow. `high` columns stay. */
export type ColumnPriority = "high" | "medium" | "low";

/** Below this width of the LIST (not the screen) rows are cards. */
export const CARDS_BELOW_PX = 900;

/**
 * Extra room a wider layout needs before the list returns to it. Without it a
 * list sitting on the boundary would flip back and forth as a scrollbar
 * appears and disappears.
 */
const RETURN_MARGIN_PX = 24;

/** Assumed width of a column that declares none. */
const UNDECLARED_COLUMN_PX = 96;

const PX_PER_REM = 16;

export interface LayoutColumn {
  id: string;
  width?: string;
  priority?: ColumnPriority;
}

/** One way to show the list: a set of columns, or cards. */
export interface ListLayout {
  kind: "table" | "cards";
  /** Ids of the columns this layout leaves out. */
  hidden: readonly string[];
  /** The narrowest list, in px, this layout is meant for. */
  needs: number;
}

/** `"14rem"` / `"80px"` as px; any other length counts as undeclared. */
export function columnWidthPx({ width }: { width?: string }): number {
  const match = width?.match(/^(\d+(?:\.\d+)?)(rem|px)$/);
  if (!match) return UNDECLARED_COLUMN_PX;
  return Number(match[1]) * (match[2] === "rem" ? PX_PER_REM : 1);
}

/**
 * Every layout of a list, widest first. Steps that would hide nothing are left
 * out. Without `cards` (a table that has no card form) the last step is the
 * smallest table.
 */
export function listLayouts({
  columns,
  cards,
}: {
  columns: readonly LayoutColumn[];
  cards: boolean;
}): ListLayout[] {
  const layouts: ListLayout[] = [];
  const steps: ReadonlySet<ColumnPriority>[] = [
    new Set(),
    new Set(["low"]),
    new Set(["low", "medium"]),
  ];
  for (const drop of steps) {
    const kept = columns.filter((column) => !drop.has(column.priority ?? "high"));
    const hidden = columns.filter((column) => !kept.includes(column)).map((column) => column.id);
    if (kept.length === 0 || layouts.at(-1)?.hidden.length === hidden.length) continue;
    const width = kept.reduce((sum, column) => sum + columnWidthPx(column), 0);
    layouts.push({
      kind: "table",
      hidden,
      needs: cards ? Math.max(width, CARDS_BELOW_PX) : width,
    });
  }
  if (cards) layouts.push({ kind: "cards", hidden: [], needs: 0 });
  return layouts;
}

/**
 * The widest layout that fits `width`. `measured` holds what a table really
 * needed when it was drawn (long words, wide badges), by layout index; it wins
 * over the declared widths when it is larger.
 */
export function pickLayout({
  layouts,
  width,
  measured,
  current,
}: {
  layouts: readonly ListLayout[];
  width: number;
  measured: ReadonlyMap<number, number>;
  /** Index of the layout on screen. */
  current: number;
}): number {
  const fits = layouts.findIndex((layout, index) => {
    const needs = Math.max(layout.needs, measured.get(index) ?? 0);
    return width >= needs + (index < current ? RETURN_MARGIN_PX : 0);
  });
  return fits === -1 ? layouts.length - 1 : fits;
}
