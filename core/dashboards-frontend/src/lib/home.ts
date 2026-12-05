import {
  DASHBOARD_GRID_COLUMNS,
  DASHBOARD_WIDGET_PANEL_TYPE,
  type Dashboard,
  type Panel,
} from "@checkstack/dashboards-common";

interface WidgetInfo {
  id: string;
  title: string;
  defaultSize: { w: number; h: number };
}

/** A widget panel for one `DashboardSlot` section. */
export function widgetPanel({
  widget,
  id,
  gridPos,
}: {
  widget: WidgetInfo;
  id: string;
  gridPos: Panel["gridPos"];
}): Panel {
  return {
    id,
    type: DASHBOARD_WIDGET_PANEL_TYPE,
    title: widget.title,
    gridPos,
    queries: [],
    options: { widgetId: widget.id },
  };
}

/**
 * The built-in home layout: every widget full-width (or its default width),
 * stacked top to bottom in priority order - what the start page showed before
 * it became configurable.
 */
export function buildDefaultHomePanels({
  widgets,
}: {
  widgets: WidgetInfo[];
}): Panel[] {
  let y = 0;
  return widgets.map((widget, index) => {
    const w = Math.min(
      DASHBOARD_GRID_COLUMNS,
      Math.max(2, widget.defaultSize.w),
    );
    const h = Math.max(2, widget.defaultSize.h);
    const panel = widgetPanel({
      widget,
      id: `widget-${index + 1}`,
      gridPos: { x: 0, y, w, h },
    });
    y += h;
    return panel;
  });
}

/** Sentinel id of the unsaved built-in home dashboard. */
export const DEFAULT_HOME_ID = "";

/** The built-in home dashboard (not stored until someone customizes it). */
export function buildDefaultHomeDashboard({
  widgets,
}: {
  widgets: WidgetInfo[];
}): Dashboard {
  return {
    id: DEFAULT_HOME_ID,
    systemId: null,
    title: "Home",
    description: null,
    tags: [],
    visibility: "authenticated",
    visibleRoleIds: [],
    panels: buildDefaultHomePanels({ widgets }),
    settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 0 },
    createdBy: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

/** Grid rows needed to show `px` of content (30px rows, 8px gaps). */
export function rowsForHeight({
  px,
  rowHeight,
  margin,
}: {
  px: number;
  rowHeight: number;
  margin: number;
}): number {
  return Math.max(1, Math.ceil((px + margin) / (rowHeight + margin)));
}

/** A widget panel's height mode (`auto` unless set). */
export function widgetHeightMode({
  panel,
}: {
  panel: Panel;
}): "auto" | "fixed" {
  return panel.options.height === "fixed" ? "fixed" : "auto";
}

/** Set a widget panel's height mode. */
export function setWidgetHeightMode({
  panel,
  height,
}: {
  panel: Panel;
  height: "auto" | "fixed";
}): Panel {
  return { ...panel, options: { ...panel.options, height } };
}

/**
 * After an edit-mode layout change: a widget whose HEIGHT changed was resized
 * by hand, so it keeps that height from now on (`fixed`). Moves and pushes
 * only change x/y and leave the mode alone. Returns `after` unchanged when
 * nothing needs marking.
 */
export function markResizedWidgetsFixed({
  before,
  after,
}: {
  before: Panel[];
  after: Panel[];
}): Panel[] {
  const previous = new Map(before.map((p) => [p.id, p]));
  let changed = false;
  const next = after.map((panel) => {
    const old = previous.get(panel.id);
    if (
      panel.type !== DASHBOARD_WIDGET_PANEL_TYPE ||
      !old ||
      old.gridPos.h === panel.gridPos.h ||
      widgetHeightMode({ panel }) === "fixed"
    ) {
      return panel;
    }
    changed = true;
    return setWidgetHeightMode({ panel, height: "fixed" });
  });
  return changed ? next : after;
}
