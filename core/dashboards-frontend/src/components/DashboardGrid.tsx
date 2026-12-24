import { type ResolvedTimeRange, type TimeRange } from "@checkstack/common";
import React, { useCallback, useMemo, useState } from "react";
import ReactGridLayout, {
  noCompactor,
  useContainerWidth,
  verticalCompactor,
  type Layout,
} from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import "./dashboard-grid.css";
import { cn, usePerformance } from "@checkstack/ui";
import { DASHBOARD_WIDGET_PANEL_TYPE, DASHBOARD_GRID_COLUMNS, DASHBOARD_MAX_PANEL_HEIGHT, type Panel } from "@checkstack/dashboards-common";
import type {
  RegisteredDataSource,
  RegisteredVisualization,
} from "../hooks/registries";
import type { DashboardWidget } from "../hooks/widgets";
import { applyLayout, sortPanelsForReading } from "../lib/layout";
import {
  markResizedWidgetsFixed,
  rowsForHeight,
  setWidgetHeightMode,
  widgetHeightMode,
} from "../lib/widget-panels";
import { collapsedPanelIds, fitLayout } from "../lib/fit-layout";
import { DashboardPanel, PANEL_DRAG_HANDLE } from "./DashboardPanel";
import { WidgetPanel, widgetForPanel } from "./WidgetPanel";

export const GRID_ROW_HEIGHT = 30;
const GRID_MARGIN = 8;
/** Below this width the grid collapses into a single readable column. */
const STACK_BELOW_PX = 720;

export interface PanelCallbacks {
  onView: (panelId: string) => void;
  onEdit?: (panelId: string) => void;
  onDuplicate?: (panelId: string) => void;
  onRemove?: (panelId: string) => void;
}

interface DashboardGridProps extends PanelCallbacks {
  panels: Panel[];
  /** The dashboard's system; null for a global dashboard. */
  systemId: string | null;
  timeRange: ResolvedTimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
  widgets: ReadonlyMap<string, DashboardWidget>;
  editing: boolean;
  onPanelsChange?: (panels: Panel[]) => void;
}

/** A widget panel that sizes to its content in view mode. */
function isAutoWidget(panel: Panel): boolean {
  return (
    panel.type === DASHBOARD_WIDGET_PANEL_TYPE &&
    widgetHeightMode({ panel }) === "auto"
  );
}

/**
 * The smallest size a panel may be resized to: a visualization's declared
 * `minSize`, widgets 4 columns (their content needs ~1/6 of the page), and
 * 2 x 2 otherwise.
 */
function minPanelSize({
  panel,
  visualizations,
}: {
  panel: Panel;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
}): { w: number; h: number } {
  if (panel.type === DASHBOARD_WIDGET_PANEL_TYPE) return { w: 4, h: 2 };
  return visualizations.get(panel.type)?.metadata.minSize ?? { w: 2, h: 2 };
}

/**
 * Whether a panel takes the height of its content when panels stand in one
 * column: everything but charts, which have no height of their own. (A panel
 * whose visualization is not installed only shows a message.)
 */
function fitsContent({
  panel,
  visualizations,
}: {
  panel: Panel;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
}): boolean {
  const visualization = visualizations.get(panel.type);
  return (
    visualization === undefined ||
    visualization.metadata.contentHeight !== undefined
  );
}

/** The lowest a chart gets when panels stand in one column, in rows. */
const STACKED_MIN_ROWS = 6;

/** Pixel height of a panel `h` rows tall (matches the grid's own math). */
export function panelPixelHeight(h: number): number {
  return h * GRID_ROW_HEIGHT + Math.max(0, h - 1) * GRID_MARGIN;
}

/** The fixed height of a panel in one column; none when it fits its content. */
function stackedPanelStyle({
  panel,
  visualizations,
}: {
  panel: Panel;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
}): React.CSSProperties | undefined {
  if (isAutoWidget(panel)) return undefined;
  const isWidget = panel.type === DASHBOARD_WIDGET_PANEL_TYPE;
  if (!isWidget && fitsContent({ panel, visualizations })) return undefined;
  // Layout elements (sections, dividers) keep their slim height.
  const chromeless =
    visualizations.get(panel.type)?.metadata.chrome === "none";
  return {
    height: panelPixelHeight(
      chromeless ? panel.gridPos.h : Math.max(panel.gridPos.h, STACKED_MIN_ROWS),
    ),
  };
}

/**
 * The 24-column dashboard grid. View mode is static; edit mode enables
 * drag (by the panel header) and resize. Narrow screens stack panels in
 * reading order instead of squeezing 24 columns.
 */
export const DashboardGrid: React.FC<DashboardGridProps> = ({
  panels,
  systemId,
  timeRange,
  onTimeRangeChange,
  dataSources,
  visualizations,
  widgets,
  editing,
  onPanelsChange,
  onView,
  onEdit,
  onDuplicate,
  onRemove,
}) => {
  const { width, mounted, containerRef } = useContainerWidth({
    measureBeforeMount: true,
  });
  const { isLowPower } = usePerformance();
  const stacked = mounted && width < STACK_BELOW_PX;

  // View mode sizes widget panels to their content (measured px per panel).
  const [contentHeights, setContentHeights] = useState<Record<string, number>>(
    {},
  );
  const reportHeight = useCallback(
    (panelId: string, px: number) =>
      setContentHeights((prev) =>
        prev[panelId] === px ? prev : { ...prev, [panelId]: px },
      ),
    [],
  );
  const heightReporters = useMemo(
    () =>
      new Map(
        panels
          .filter((p) => p.type === DASHBOARD_WIDGET_PANEL_TYPE)
          .map((p) => [p.id, (px: number) => reportHeight(p.id, px)]),
      ),
    [panels, reportHeight],
  );

  // View mode: widgets take their content height, and the row-aware fitter
  // keeps side-by-side panels aligned (no vertical compaction to undo it).
  const fittedPositions = useMemo(() => {
    if (editing) return;
    const fitted = new Map<string, number>();
    for (const p of panels) {
      const measured = contentHeights[p.id];
      // Only auto-height widgets follow their content; everything else keeps
      // the size it was given.
      if (!isAutoWidget(p) || measured === undefined) continue;
      fitted.set(
        p.id,
        measured === 0
          ? 0
          : rowsForHeight({
              px: measured,
              rowHeight: GRID_ROW_HEIGHT,
              margin: GRID_MARGIN,
            }),
      );
    }
    return fitLayout({ panels, fitted });
  }, [panels, contentHeights, editing]);

  // Widgets that render nothing: hidden outright (see `collapsedPanelIds`).
  const collapsed = useMemo(
    () => collapsedPanelIds({ positions: fittedPositions }),
    [fittedPositions],
  );

  const layout: Layout = useMemo(
    () =>
      panels.map((p) => {
        const pos = fittedPositions?.get(p.id) ?? p.gridPos;
        const min = minPanelSize({ panel: p, visualizations });
        return {
          i: p.id,
          ...pos,
          minW: min.w,
          minH: fittedPositions ? 0 : min.h,
          maxH: fittedPositions ? undefined : DASHBOARD_MAX_PANEL_HEIGHT,
        };
      }),
    [panels, fittedPositions, visualizations],
  );

  const handleLayoutChange = useCallback(
    (next: Layout) => {
      if (!editing || !onPanelsChange) return;
      const moved = applyLayout({ panels, layout: next });
      if (moved === panels) return;
      // A widget resized by hand keeps that height from now on.
      onPanelsChange(markResizedWidgetsFixed({ before: panels, after: moved }));
    },
    [editing, onPanelsChange, panels],
  );

  const renderPanel = (panel: Panel, eager: boolean) =>
    panel.type === DASHBOARD_WIDGET_PANEL_TYPE ? (
      <WidgetPanel
        panel={panel}
        widget={widgetForPanel({ panel, widgets })}
        editing={editing && !stacked}
        onContentHeight={heightReporters.get(panel.id)}
        onHeightModeChange={
          onPanelsChange
            ? (height) =>
                onPanelsChange(
                  panels.map((p) =>
                    p.id === panel.id
                      ? setWidgetHeightMode({ panel: p, height })
                      : p,
                  ),
                )
            : undefined
        }
        onDuplicate={onDuplicate ? () => onDuplicate(panel.id) : undefined}
        onRemove={onRemove ? () => onRemove(panel.id) : undefined}
      />
    ) : (
      <DashboardPanel
        panel={panel}
        systemId={systemId}
        timeRange={timeRange}
        onTimeRangeChange={onTimeRangeChange}
        dataSources={dataSources}
        visualizations={visualizations}
        editing={editing && !stacked}
        eager={eager}
        fitContent={stacked && fitsContent({ panel, visualizations })}
        onView={() => onView(panel.id)}
        onEdit={onEdit ? () => onEdit(panel.id) : undefined}
        onDuplicate={onDuplicate ? () => onDuplicate(panel.id) : undefined}
        onRemove={onRemove ? () => onRemove(panel.id) : undefined}
      />
    );

  if (stacked) {
    return (
      <div ref={containerRef} className="flex flex-col gap-2">
        {editing && (
          <p className="text-sm text-muted-foreground">
            You can add, edit and remove panels here. To move or resize them, use
            a wider screen.
          </p>
        )}
        {sortPanelsForReading({ panels }).map((panel) => (
          <div
            key={panel.id}
            data-panel-id={panel.id}
            style={stackedPanelStyle({ panel, visualizations })}
          >
            {renderPanel(panel, false)}
          </div>
        ))}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="w-full">
      {mounted && (
        <ReactGridLayout
          className={cn(
            "dashboard-grid",
            (isLowPower || !editing) && "dashboard-grid--static",
          )}
          width={width}
          layout={layout}
          gridConfig={{
            cols: DASHBOARD_GRID_COLUMNS,
            rowHeight: GRID_ROW_HEIGHT,
            margin: [GRID_MARGIN, GRID_MARGIN],
            containerPadding: [0, 0],
          }}
          dragConfig={{ enabled: editing, handle: `.${PANEL_DRAG_HANDLE}` }}
          resizeConfig={{ enabled: editing, handles: ["se"] }}
          compactor={editing ? verticalCompactor : noCompactor}
          onLayoutChange={handleLayoutChange}
        >
          {panels.map((panel) => (
            <div
              key={panel.id}
              // Still mounted so the widget can report content later.
              className={
                collapsed.has(panel.id)
                  ? "!h-0 overflow-hidden"
                  : undefined
              }
            >
              {renderPanel(panel, false)}
            </div>
          ))}
        </ReactGridLayout>
      )}
    </div>
  );
};
