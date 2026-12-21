import { type ResolvedTimeRange, type TimeRange } from "@checkstack/common";
import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Copy,
  GripVertical,
  Info,
  Lock,
  Maximize2,
  MoreVertical,
  MousePointerClick,
  Pencil,
  Trash,
} from "lucide-react";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  MenuCloseContext,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Spinner,
  Tooltip,
  cn,
  usePerformance,
} from "@checkstack/ui";
import {
  currentVisualizationOptions,
  type DataSourceQueryContext,
  type Panel,
} from "@checkstack/dashboards-common";
import type {
  RegisteredDataSource,
  RegisteredVisualization,
} from "../hooks/registries";
import { useElementSize } from "../hooks/useElementSize";
import { QueryChain, type QueryResultEntry } from "./QueryChain";
import { PanelMessage } from "./option-fields";
import { panelBodyState, panelHeaderState } from "../lib/panel-results";

export const PANEL_DRAG_HANDLE = "dashboard-panel-drag-handle";

export interface PanelActions {
  onView?: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onRemove?: () => void;
}

interface DashboardPanelProps extends PanelActions {
  panel: Panel;
  /** The dashboard's system; null on a global dashboard. */
  systemId: string | null;
  timeRange: ResolvedTimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
  dataSources: ReadonlyMap<string, RegisteredDataSource>;
  visualizations: ReadonlyMap<string, RegisteredVisualization>;
  /** Edit mode: show the drag handle. */
  editing?: boolean;
  /** Force data loading even before the panel scrolls into view. */
  eager?: boolean;
  className?: string;
}

export const PanelMenu: React.FC<PanelActions> = ({
  onView,
  onEdit,
  onDuplicate,
  onRemove,
}) => {
  const [open, setOpen] = useState(false);
  if (!onView && !onEdit && !onDuplicate && !onRemove) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Panel menu"
          className="rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/panel:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-44 p-1">
        <MenuCloseContext.Provider value={{ onClose: () => setOpen(false) }}>
          {onView && (
            <DropdownMenuItem
              icon={<Maximize2 className="h-4 w-4" />}
              onClick={onView}
            >
              View
            </DropdownMenuItem>
          )}
          {onEdit && (
            <DropdownMenuItem
              icon={<Pencil className="h-4 w-4" />}
              onClick={onEdit}
            >
              Edit
            </DropdownMenuItem>
          )}
          {onDuplicate && (
            <DropdownMenuItem
              icon={<Copy className="h-4 w-4" />}
              onClick={onDuplicate}
            >
              Duplicate
            </DropdownMenuItem>
          )}
          {onRemove && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                icon={<Trash className="h-4 w-4 text-destructive" />}
                className="text-destructive"
                onClick={onRemove}
              >
                Remove
              </DropdownMenuItem>
            </>
          )}
        </MenuCloseContext.Provider>
      </PopoverContent>
    </Popover>
  );
};

/** The visualization body for a finished query chain. */
const PanelBody: React.FC<{
  panel: Panel;
  results: QueryResultEntry[];
  visualization: RegisteredVisualization;
  width: number;
  height: number;
  timeRange: ResolvedTimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
}> = ({
  panel,
  results,
  visualization,
  width,
  height,
  timeRange,
  onTimeRangeChange,
}) => {
  const body = useMemo(() => panelBodyState({ results }), [results]);
  if (body.kind === "loading") {
    return <Skeleton variant="chart" className="h-full w-full" />;
  }
  if (body.kind === "denied") {
    return (
      <PanelMessage
        icon={<Lock className="h-6 w-6" />}
        title="No access"
        description="You do not have access to the data of this panel."
      />
    );
  }
  if (body.kind === "needs-input") {
    return (
      <PanelMessage
        icon={<MousePointerClick className="h-6 w-6" />}
        title="Pick a system to see data"
        description={body.message}
      />
    );
  }
  if (body.kind === "error") {
    // The query's letter ("A:") is internal: it only names a query when the
    // panel has several.
    const several = panel.queries.filter((query) => !query.hidden).length > 1;
    return (
      <PanelMessage
        icon={<AlertTriangle className="h-6 w-6" />}
        title="Could not load this panel"
        description={body.problems
          .map((p) => (several ? `${p.refId}: ${p.message}` : p.message))
          .join("\n")}
      />
    );
  }
  const { Component } = visualization;
  return (
    <Component
      frames={body.frames}
      options={currentVisualizationOptions({
        metadata: visualization.metadata,
        options: panel.options,
      })}
      width={width}
      height={height}
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      title={panel.title}
      description={panel.description}
    />
  );
};

/**
 * One dashboard panel: header (title, description, status, menu) + the
 * visualization fed by the panel's queries. Queries start once the panel is
 * near the viewport, so long dashboards only fetch what you look at.
 */
export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  panel,
  systemId,
  timeRange,
  onTimeRangeChange,
  dataSources,
  visualizations,
  editing,
  eager,
  className,
  ...actions
}) => {
  // Measure the whole card (outside the query chain, whose subtree remounts
  // when queries change); the body is the card minus header + padding.
  const {
    ref,
    width: cardWidth,
    height: cardHeight,
    seen,
  } = useElementSize<HTMLDivElement>();
  // A panel with no title (and no description) drops its header row outside
  // edit mode, so e.g. a markdown section header doesn't waste a row. The menu
  // and status icons float over the top-right corner instead.
  const visualization = visualizations.get(panel.type);
  // Layout elements (section headers, dividers) draw straight onto the
  // dashboard in view mode: no card, no header, no padding.
  // In edit mode they get a dashed outline and are dragged by their whole
  // body (a header row would not fit a one-row divider).
  const chromeless = visualization?.metadata.chrome === "none";
  const headerless =
    chromeless || (!editing && panel.title.trim() === "" && !panel.description);
  const inset = chromeless ? (editing ? 10 : 0) : 16;
  const width = Math.max(0, cardWidth - inset);
  const height = Math.max(0, cardHeight - (headerless ? inset : 32 + 8));
  // Bucket the width so resizing doesn't refetch on every pixel.
  const widthBucket = Math.round(width / 200);
  const { isLowPower } = usePerformance();

  const context: DataSourceQueryContext = useMemo(
    () => ({
      // Empty on a global dashboard: each query then names its own system.
      systemId: systemId ?? "",
      timeRange,
      maxDataPoints: Math.max(50, Math.min(1000, widthBucket * 100 || 300)),
    }),
    [systemId, timeRange, widthBucket],
  );

  return (
    <div
      ref={ref}
      className={cn(
        "group/panel relative flex h-full w-full flex-col overflow-hidden",
        chromeless
          ? editing &&
              `rounded-lg border border-dashed border-primary/40 bg-card px-1 ${PANEL_DRAG_HANDLE} cursor-move`
          : cn(
              "rounded-lg border border-border bg-card",
              !isLowPower && "transition-colors",
              "hover:border-border-strong",
            ),
        className,
      )}
    >
      <QueryChain
        queries={visualization?.metadata.acceptsQueries ? panel.queries : []}
        index={0}
        results={[]}
        dataSources={dataSources}
        context={context}
        enabled={seen || eager === true}
        render={(results) => {
          const { errors, denied, fetching } = panelHeaderState({ results });
          return (
            <>
              <div
                className={cn(
                  "flex shrink-0 items-center gap-1",
                  headerless ? "absolute right-1 top-1 z-10" : "h-8 px-2",
                  editing && !chromeless && `${PANEL_DRAG_HANDLE} cursor-move`,
                )}
              >
                {editing && !chromeless && (
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                )}
                {!headerless && (
                  <h3
                    className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
                    title={panel.title}
                  >
                    {panel.title}
                  </h3>
                )}
                {fetching && !isLowPower && (
                  <Spinner className="h-3 w-3 text-muted-foreground" />
                )}
                {errors.length > 0 && (
                  <Tooltip
                    content={errors
                      .map((e) =>
                        panel.queries.filter((query) => !query.hidden).length > 1
                          ? `${e.refId}: ${e.message}`
                          : e.message,
                      )
                      .join("\n")}
                  >
                    <span className="text-destructive" aria-label="Query error">
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                  </Tooltip>
                )}
                {denied.length > 0 && (
                  <Tooltip
                    content={`No access to the data of ${denied.join(", ")}`}
                  >
                    <span
                      className="text-muted-foreground"
                      aria-label="No access to a query"
                    >
                      <Lock className="h-3.5 w-3.5" />
                    </span>
                  </Tooltip>
                )}
                {panel.description && !chromeless && (
                  <Tooltip content={panel.description}>
                    <span
                      className="text-muted-foreground"
                      aria-label="Panel description"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </span>
                  </Tooltip>
                )}
                <PanelMenu {...actions} />
              </div>
              <div
                className={cn(
                  "relative min-h-0 flex-1",
                  !chromeless && "px-2 pb-2",
                  chromeless && editing && "py-1",
                  headerless && !chromeless && "pt-2",
                )}
              >
                {visualization ? (
                  visualization.metadata.acceptsQueries &&
                  panel.queries.length === 0 ? (
                    <PanelMessage
                      title="No queries yet"
                      description={
                        actions.onEdit
                          ? "Edit the panel to add a query."
                          : undefined
                      }
                    />
                  ) : width > 0 && height > 0 ? (
                    <PanelBody
                      panel={panel}
                      results={results}
                      visualization={visualization}
                      width={width}
                      height={height}
                      timeRange={timeRange}
                      onTimeRangeChange={onTimeRangeChange}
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
            </>
          );
        }}
      />
    </div>
  );
};
