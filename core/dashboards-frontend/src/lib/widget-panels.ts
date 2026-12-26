import {
  DASHBOARD_WIDGET_PANEL_TYPE,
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
