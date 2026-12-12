import {
  DASHBOARD_WIDGET_PANEL_TYPE,
  type GridPos,
  type Panel,
  type WallPanelSnapshot,
} from "@checkstack/dashboards-common";
import { fitLayout } from "./fit-layout";
import { rowsForHeight, widgetHeightMode } from "./widget-panels";

/**
 * Pure layout math of the wall view. The wall draws the SAME grid as the app
 * (24 columns, 30 px rows, 8 px gaps), so a panel `h` rows tall is
 * `h * 30 + (h - 1) * 8` px high in both. Two things differ on a TV:
 *
 * - no browser measures a widget's content, so widgets that size to their
 *   content (`auto` height) use an ESTIMATE from the rows they were served
 *   (the same row-band fitter the app uses keeps neighbours aligned);
 * - nobody can scroll a TV, so a layout taller than the screen is scaled down
 *   as a whole ({@link wallScale}) instead of overflowing.
 */

/** Row height of the dashboard grid (matches `GRID_ROW_HEIGHT` in the app). */
export const WALL_ROW_PX = 30;
/** Gap between panels (matches the app's grid margin). */
export const WALL_GAP_PX = 8;
/** The smallest scale a tall layout is shrunk to before it is cropped instead. */
export const WALL_MIN_SCALE = 0.4;

/** Header and per-row height of a table / status widget, for the row estimate. */
const WIDGET_HEADER_PX = 40;
const WIDGET_ROW_PX = 30;

/** Pixel height of a block `rows` grid rows tall. */
export function wallGridHeightPx({ rows }: { rows: number }): number {
  if (rows <= 0) return 0;
  return rows * WALL_ROW_PX + (rows - 1) * WALL_GAP_PX;
}

/**
 * PURE: how many grid rows the frames of a widget need (0 = nothing to show, so
 * the widget collapses like it does in the app). Only table-shaped frames carry
 * a row count; anything else keeps its stored height (`undefined`).
 */
export function estimateWidgetRows({
  widget,
}: {
  widget: WallPanelSnapshot["widget"];
}): number | undefined {
  if (widget?.status !== "ok") return undefined;
  const rows = widget.frames.reduce(
    (total, frame) => total + (frame.kind === "table" ? frame.rows.length : 0),
    0,
  );
  if (!widget.frames.some((frame) => frame.kind === "table")) return undefined;
  if (rows === 0) return 0;
  return rowsForHeight({
    px: WIDGET_HEADER_PX + rows * WIDGET_ROW_PX,
    rowHeight: WALL_ROW_PX,
    margin: WALL_GAP_PX,
  });
}

/**
 * PURE: the wall position of every panel. The stored layout, except that an
 * `auto`-height widget takes the rows its served content needs (see
 * {@link estimateWidgetRows}), with the row-band fitter moving everything
 * below it.
 */
export function wallLayout({
  panels,
  snapshots,
}: {
  panels: readonly Panel[];
  snapshots: ReadonlyMap<string, WallPanelSnapshot>;
}): Map<string, GridPos> {
  const fitted = new Map<string, number>();
  for (const panel of panels) {
    if (
      panel.type !== DASHBOARD_WIDGET_PANEL_TYPE ||
      widgetHeightMode({ panel }) !== "auto"
    ) {
      continue;
    }
    const rows = estimateWidgetRows({ widget: snapshots.get(panel.id)?.widget });
    if (rows !== undefined) fitted.set(panel.id, rows);
  }
  return fitLayout({
    panels: panels.map((p) => ({ id: p.id, gridPos: p.gridPos })),
    fitted,
  });
}

/** PURE: rows the layout occupies (the bottom edge of the lowest panel). */
export function wallRows({
  positions,
}: {
  positions: ReadonlyMap<string, GridPos>;
}): number {
  let rows = 0;
  for (const { y, h } of positions.values()) {
    if (h > 0) rows = Math.max(rows, y + h);
  }
  return rows;
}

/**
 * PURE: the scale that fits a layout `naturalHeight` px tall into
 * `availableHeight` px. Never above 1 (a short layout is not enlarged, like in
 * the app) and never below {@link WALL_MIN_SCALE} (past that the rest is cropped
 * rather than drawn unreadably small). Unknown sizes give 1.
 */
export function wallScale({
  naturalHeight,
  availableHeight,
}: {
  naturalHeight: number;
  availableHeight: number;
}): number {
  if (naturalHeight <= 0 || availableHeight <= 0) return 1;
  return Math.min(1, Math.max(WALL_MIN_SCALE, availableHeight / naturalHeight));
}
