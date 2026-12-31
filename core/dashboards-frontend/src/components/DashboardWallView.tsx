import { loadErrorText, type ResolvedTimeRange } from "@checkstack/common";
import React, { useMemo } from "react";
import { AlertTriangle, MonitorOff } from "lucide-react";
import type { WallLinkViewProps } from "@checkstack/triage-common";
import { WallClock, WallFreshness } from "@checkstack/triage-frontend";
import {
  DASHBOARD_GRID_COLUMNS,
  currentVisualizationOptions,
  type GridPos,
  type Panel,
} from "@checkstack/dashboards-common";
import { cn } from "@checkstack/ui";
import { useVisualizations, type RegisteredVisualization } from "../hooks/registries";
import { useElementSize } from "../hooks/useElementSize";
import {
  indexSnapshots,
  parseDashboardWallPayload,
  wallTileContent,
  wallHasFailures,
  wallTilePlacement,
} from "../lib/wall-view";
import {
  WALL_GAP_PX,
  WALL_ROW_PX,
  wallGridHeightPx,
  wallLayout,
  wallRows,
  wallScale,
} from "../lib/wall-layout";
import { FIT_MAX_PX, PANEL_NOTE_PX } from "../lib/content-height";
import { PanelMessage } from "./option-fields";
import { PanelNote } from "./PanelNote";

/**
 * Page padding (`PublicWallPage`: 1.5rem each side) the wall root leaves free,
 * so the page itself never needs a scrollbar.
 */
const PAGE_PADDING = "3rem";
/** Below this body width (px) the wall stacks its tiles in one column. */
const WALL_STACK_BELOW_PX = 640;

const WallTile: React.FC<{
  panel: Panel;
  gridPos: GridPos;
  snapshot: Parameters<typeof wallTileContent>[0]["snapshot"];
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
  timeRange: ResolvedTimeRange;
  /** Phone: one full-width tile per row. Charts keep their grid height. */
  stacked: boolean;
}> = ({ panel, gridPos, snapshot, visualizations, timeRange, stacked }) => {
  const { ref, width: cardWidth, height: cardHeight } = useElementSize<HTMLDivElement>();
  const own = visualizations.get(panel.type);
  const content = wallTileContent({
    snapshot,
    acceptsQueries: own?.metadata.acceptsQueries ?? false,
    accepts: own?.metadata.accepts ?? [],
  });
  // A summary or a widget is drawn by the visualization the server named.
  const visualization =
    content.kind === "frames" && content.visualization
      ? visualizations.get(content.visualization)
      : own;
  const title = content.kind === "frames" && content.title ? content.title : panel.title;
  const summary = content.kind === "frames" ? content.summary : undefined;
  const chromeless = visualization?.metadata.chrome === "none";
  const headerless = chromeless || (title.trim() === "" && !panel.description);
  const width = Math.max(0, cardWidth - (chromeless ? 0 : 16));
  const notice = content.kind === "frames" ? content.notice : undefined;
  const contentHeight = visualization?.metadata.contentHeight;
  const fitContent = stacked && (content.kind === "message" || contentHeight !== undefined);
  const height = Math.max(
    0,
    (fitContent ? FIT_MAX_PX : cardHeight) -
      (headerless ? (chromeless ? 0 : 16) : 40) -
      (summary ? PANEL_NOTE_PX : 0) -
      (notice ? PANEL_NOTE_PX : 0),
  );
  const Component = visualization?.Component;
  const options = visualization
    ? currentVisualizationOptions({
        metadata: visualization.metadata,
        options: panel.options,
      })
    : panel.options;
  const ownHeight =
    fitContent && content.kind === "frames" && typeof contentHeight === "function"
      ? contentHeight({ frames: content.frames, options, width })
      : undefined;
  const placement = stacked
    ? { height: wallGridHeightPx({ rows: gridPos.h }) }
    : wallTilePlacement({ panel: { gridPos } });

  return (
    <div
      ref={ref}
      className={cn(
        "relative flex w-full min-w-0 shrink-0 flex-col overflow-hidden",
        !fitContent && "h-full",
        chromeless ? "" : "rounded-md border border-border bg-surface",
      )}
      style={
        fitContent
          ? contentHeight === "auto"
            ? { maxHeight: FIT_MAX_PX }
            : undefined
          : placement
      }
      data-panel-id={panel.id}
    >
      {!headerless && (
        <div className="flex h-8 shrink-0 items-center gap-2 px-2">
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {title}
          </h2>
        </div>
      )}
      <div
        className={cn(
          "min-h-0 flex-1",
          fitContent && "flex flex-col",
          !chromeless && "px-2 pb-2",
          headerless && !chromeless && "pt-2",
        )}
        style={ownHeight === undefined ? undefined : { flex: "none", height: ownHeight + 8 }}
      >
        {content.kind === "message" ? (
          <PanelMessage
            icon={<MonitorOff className="h-6 w-6" />}
            title={content.title}
            description={content.description}
          />
        ) : Component ? (
          width > 0 && height > 0 ? (
            <Component
              frames={content.frames}
              options={options}
              width={width}
              height={ownHeight ?? height}
              timeRange={timeRange}
              title={title}
              description={panel.description}
            />
          ) : null
        ) : (
          <PanelMessage
            icon={<AlertTriangle className="h-6 w-6" />}
            title="Unknown visualization"
            description="The plugin that provides this visualization is not installed."
          />
        )}
      </div>
      {summary && <PanelNote className="px-2">{summary}</PanelNote>}
      {/* A line, not a tooltip: nobody can point at a TV. */}
      {notice && (
        <PanelNote tone="warning" className="px-2">
          {notice}
        </PanelNote>
      )}
    </div>
  );
};

/**
 * The kiosk (wall) view of a dashboard wall link: read-only, no chrome, drawn
 * from the server's snapshot instead of live queries. Panels whose data source
 * has no wall reader (or that lost access) show a clear tile.
 *
 * Layout: the dashboard's stored grid (24 columns, 30 px rows), with widgets
 * that size to their content taking the rows they were served. Nobody can
 * scroll a TV, so the whole grid is scaled down when it is taller than the
 * screen, and every tile clips what overflows it (scrollbars are hidden).
 */
export const DashboardWallView: React.FC<WallLinkViewProps> = ({
  view,
  lastUpdatedAt,
  pausedAt,
}) => {
  const visualizations = useVisualizations();
  const { ref: bodyRef, width: bodyWidth, height: bodyHeight } =
    useElementSize<HTMLDivElement>();
  const payload = useMemo(
    () => parseDashboardWallPayload({ payload: view.payload }),
    [view.payload],
  );
  const snapshots = useMemo(
    () => indexSnapshots({ snapshots: payload?.snapshots ?? [] }),
    [payload],
  );
  const timeRange = useMemo<ResolvedTimeRange>(
    () => ({
      from: new Date(payload?.window.from ?? view.generatedAt),
      to: new Date(payload?.window.to ?? view.generatedAt),
    }),
    [payload, view.generatedAt],
  );
  const positions = useMemo(
    () =>
      wallLayout({ panels: payload?.dashboard.panels ?? [], snapshots }),
    [payload, snapshots],
  );
  if (!payload) {
    return (
      <PanelMessage
        icon={<AlertTriangle className="h-6 w-6" />}
        title="Wall unavailable"
        description="This wall link returned a dashboard this screen cannot draw."
      />
    );
  }
  // On a phone the 24-column grid is unreadable: one column, in reading order
  // (top to bottom, left to right), scrolled instead of scaled down.
  const stacked = bodyWidth > 0 && bodyWidth < WALL_STACK_BELOW_PX;
  const rows = Math.max(1, wallRows({ positions }));
  const naturalHeight = wallGridHeightPx({ rows });
  const scale = stacked
    ? 1
    : wallScale({ naturalHeight, availableHeight: bodyHeight });
  const readingOrder = stacked
    ? payload.dashboard.panels.toSorted((a, b) => {
        const pa = positions.get(a.id) ?? a.gridPos;
        const pb = positions.get(b.id) ?? b.gridPos;
        return pa.y - pb.y || pa.x - pb.x;
      })
    : payload.dashboard.panels;
  return (
    <div
      className="flex flex-col gap-3 overflow-hidden [&_*]:[scrollbar-width:none] [&_*::-webkit-scrollbar]:hidden"
      style={{ height: `calc(100dvh / var(--wall-zoom, 1) - ${PAGE_PADDING})` }}
      data-testid="dashboard-wall-view"
    >
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-bold text-foreground">
            {view.title}
          </h1>
          <WallFreshness
            lastUpdatedAt={lastUpdatedAt}
            pausedAt={pausedAt}
            missing={
              wallHasFailures({ snapshots: payload.snapshots })
                ? loadErrorText({ thing: "some panels" })
                : undefined
            }
          />
        </div>
        <WallClock />
      </header>
      {payload.dashboard.panels.length === 0 ? (
        <p className="rounded-md border border-border bg-surface p-4 text-muted-foreground">
          This dashboard has no panels.
        </p>
      ) : (
        <div
          ref={bodyRef}
          className={cn("min-h-0 flex-1", stacked ? "overflow-y-auto" : "overflow-hidden")}
        >
          <div
            className={stacked ? "flex flex-col gap-2" : "grid"}
            data-testid="dashboard-wall-grid"
            data-scale={scale}
            style={stacked ? undefined : {
              // Laid out at `1 / scale` of the screen and scaled down, so a tall
              // dashboard keeps its proportions and fits without scrolling.
              width: scale < 1 && bodyWidth > 0 ? bodyWidth / scale : undefined,
              transform: scale < 1 ? `scale(${scale})` : undefined,
              transformOrigin: "top left",
              gridTemplateColumns: `repeat(${DASHBOARD_GRID_COLUMNS}, minmax(0, 1fr))`,
              gridAutoRows: `${WALL_ROW_PX}px`,
              gridTemplateRows: `repeat(${rows}, ${WALL_ROW_PX}px)`,
              gap: `${WALL_GAP_PX}px`,
            }}
          >
            {readingOrder.map((panel) => {
              const gridPos = positions.get(panel.id) ?? panel.gridPos;
              // A widget with nothing to show takes no space (as in the app).
              if (gridPos.h <= 0) return null;
              return (
                <WallTile
                  key={panel.id}
                  panel={panel}
                  gridPos={gridPos}
                  snapshot={snapshots.get(panel.id)}
                  visualizations={visualizations}
                  timeRange={timeRange}
                  stacked={stacked}
                />
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
