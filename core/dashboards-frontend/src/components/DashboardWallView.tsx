import React, { useMemo } from "react";
import { AlertTriangle, MonitorOff } from "lucide-react";
import type { WallLinkViewProps } from "@checkstack/triage-common";
import { WallClock, WallFreshness } from "@checkstack/triage-frontend";
import {
  DASHBOARD_GRID_COLUMNS,
  type Panel,
  type ResolvedTimeRange,
} from "@checkstack/dashboards-common";
import { Tooltip, cn } from "@checkstack/ui";
import { useVisualizations, type RegisteredVisualization } from "../hooks/registries";
import { useElementSize } from "../hooks/useElementSize";
import {
  indexSnapshots,
  parseDashboardWallPayload,
  wallTileContent,
  wallTilePlacement,
} from "../lib/wall-view";
import { PanelMessage } from "./option-fields";

/** Row height of the wall grid; matches the dashboard grid. */
const WALL_ROW_PX = 30;
const WALL_GAP_PX = 8;

const WallTile: React.FC<{
  panel: Panel;
  snapshot: Parameters<typeof wallTileContent>[0]["snapshot"];
  visualization: RegisteredVisualization | undefined;
  timeRange: ResolvedTimeRange;
}> = ({ panel, snapshot, visualization, timeRange }) => {
  const { ref, width: cardWidth, height: cardHeight } = useElementSize<HTMLDivElement>();
  const chromeless = visualization?.metadata.chrome === "none";
  const headerless = chromeless || (panel.title.trim() === "" && !panel.description);
  const width = Math.max(0, cardWidth - (chromeless ? 0 : 16));
  const height = Math.max(0, cardHeight - (headerless ? (chromeless ? 0 : 16) : 40));
  const content = wallTileContent({
    snapshot,
    acceptsQueries: visualization?.metadata.acceptsQueries ?? false,
  });
  const Component = visualization?.Component;

  return (
    <div
      ref={ref}
      className={cn(
        "relative flex h-full w-full min-w-0 flex-col overflow-hidden",
        chromeless ? "" : "rounded-md border border-border bg-surface",
      )}
      style={wallTilePlacement({ panel })}
      data-panel-id={panel.id}
    >
      {!headerless && (
        <div className="flex h-8 shrink-0 items-center gap-2 px-2">
          <h2 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {panel.title}
          </h2>
          {content.kind === "frames" && content.notice && (
            <Tooltip content={content.notice}>
              <span className="text-status-degraded-text" aria-label={content.notice}>
                <AlertTriangle className="h-3.5 w-3.5" />
              </span>
            </Tooltip>
          )}
        </div>
      )}
      <div className={cn("min-h-0 flex-1", !chromeless && "px-2 pb-2", headerless && !chromeless && "pt-2")}>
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
              options={panel.options}
              width={width}
              height={height}
              timeRange={timeRange}
              title={panel.title}
              description={panel.description}
            />
          ) : null
        ) : (
          <PanelMessage
            icon={<AlertTriangle className="h-6 w-6" />}
            title="Unknown visualization"
            description={`"${panel.type}" is not installed.`}
          />
        )}
      </div>
    </div>
  );
};

/**
 * The kiosk (wall) view of a dashboard wall link: read-only, no chrome, drawn
 * from the server's snapshot instead of live queries. Panels whose data source
 * has no wall reader (or that lost access) show a clear tile.
 */
export const DashboardWallView: React.FC<WallLinkViewProps> = ({
  view,
  lastUpdatedAt,
  pausedAt,
}) => {
  const visualizations = useVisualizations();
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
  if (!payload) {
    return (
      <PanelMessage
        icon={<AlertTriangle className="h-6 w-6" />}
        title="Wall unavailable"
        description="This wall link returned a dashboard this screen cannot draw."
      />
    );
  }
  let rows = 1;
  for (const panel of payload.dashboard.panels) {
    rows = Math.max(rows, panel.gridPos.y + panel.gridPos.h);
  }
  return (
    <div className="flex flex-col gap-5" data-testid="dashboard-wall-view">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-bold text-foreground">
            {view.title}
          </h1>
          <WallFreshness
            lastUpdatedAt={lastUpdatedAt}
            pausedAt={pausedAt}
            incomplete={payload.truncated}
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
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${DASHBOARD_GRID_COLUMNS}, minmax(0, 1fr))`,
            gridAutoRows: `${WALL_ROW_PX}px`,
            gridTemplateRows: `repeat(${rows}, ${WALL_ROW_PX}px)`,
            gap: `${WALL_GAP_PX}px`,
          }}
        >
          {payload.dashboard.panels.map((panel) => (
            <WallTile
              key={panel.id}
              panel={panel}
              snapshot={snapshots.get(panel.id)}
              visualization={visualizations.get(panel.type)}
              timeRange={timeRange}
            />
          ))}
        </div>
      )}
    </div>
  );
};
