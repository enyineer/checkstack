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
  PackageX,
} from "lucide-react";
import {
  ActionIcon,
  DropdownMenuItem,
  DropdownMenuSeparator,
  IconButton,
  MenuList,
  Popover,
  PopoverContent,
  PopoverTrigger,
  QueryErrorState,
  Skeleton,
  Spinner,
  Subheading,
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
import { PanelNote } from "./PanelNote";
import {
  EMPTY_PANEL_PX,
  FIT_MAX_PX,
  PANEL_NOTE_PX,
} from "../lib/content-height";
import {
  panelBodyState,
  panelQueryStatus,
  partialResultNote,
} from "../lib/panel-results";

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
  /**
   * Take the height of the content instead of filling the parent (panels in one
   * column). Only for a visualization that declares its `contentHeight`.
   */
  fitContent?: boolean;
  /** The tallest a panel with `fitContent` gets before it scrolls. */
  fitMaxPx?: number;
  /** The panel fills a dialog, which already is its card: no border of its own. */
  inDialog?: boolean;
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
        <IconButton
          size="sm"
          label="Panel menu"
          icon={<MoreVertical />}
          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/panel:opacity-100 [@media(hover:none)]:opacity-100 data-[state=open]:opacity-100"
        />
      </PopoverTrigger>
      <PopoverContent className="w-44 p-1">
        <MenuList ariaLabel="Panel actions" onClose={() => setOpen(false)}>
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
              icon={<ActionIcon kind="edit" />}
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
                icon={<ActionIcon kind="remove" />}
                tone="danger"
                onClick={onRemove}
              >
                Remove
              </DropdownMenuItem>
            </>
          )}
        </MenuList>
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
  fitContent: boolean;
  timeRange: ResolvedTimeRange;
  onTimeRangeChange?: (range: TimeRange) => void;
}> = ({
  panel,
  results,
  visualization,
  width,
  height,
  fitContent,
  timeRange,
  onTimeRangeChange,
}) => {
  const body = useMemo(() => panelBodyState({ results }), [results]);
  if (body.kind === "loading") {
    return (
      <Skeleton
        variant="chart"
        className="h-full w-full"
        style={fitContent ? { height: EMPTY_PANEL_PX } : undefined}
      />
    );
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
  if (body.kind === "not-installed") {
    return (
      <PanelMessage
        icon={<PackageX className="h-6 w-6" />}
        title="Data source not installed"
        description="The plugin that provides the data of this panel is not installed."
      />
    );
  }
  if (body.kind === "needs-input") {
    return (
      <PanelMessage
        icon={<MousePointerClick className="h-6 w-6" />}
        title={body.message}
      />
    );
  }
  if (body.kind === "error") {
    return (
      <div className="flex h-full w-full flex-col items-center gap-1 overflow-auto p-4 text-center">
        {/* `my-auto`, not `justify-center`: a long reason stays scrollable. */}
        <AlertTriangle className="mt-auto h-6 w-6 shrink-0 text-muted-foreground/60" aria-hidden />
        <QueryErrorState
          compact
          resource="this panel"
          error={body.problems[0].error}
          onRetry={() => {
            for (const { read } of results) {
              if (read.state === "error") void read.refetch();
            }
          }}
          className="mb-auto max-w-sm"
        />
      </div>
    );
  }
  const { Component } = visualization;
  const { contentHeight } = visualization.metadata;
  const options = currentVisualizationOptions({
    metadata: visualization.metadata,
    options: panel.options,
  });
  const ownHeight =
    fitContent && typeof contentHeight === "function"
      ? contentHeight({ frames: body.frames, options, width })
      : undefined;
  const drawing = (
    <Component
      frames={body.frames}
      options={options}
      width={width}
      height={ownHeight ?? height}
      timeRange={timeRange}
      onTimeRangeChange={onTimeRangeChange}
      title={panel.title}
      description={panel.description}
    />
  );
  return ownHeight === undefined ? (
    drawing
  ) : (
    <div className="shrink-0" style={{ height: ownHeight }}>
      {drawing}
    </div>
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
  fitContent = false,
  fitMaxPx = FIT_MAX_PX,
  inDialog = false,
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
  const chromeHeight = headerless ? inset : 32 + 8;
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
        "group/panel relative flex w-full flex-col overflow-hidden",
        !fitContent && "h-full",
        chromeless
          ? editing &&
              `rounded-lg border border-dashed border-primary/40 bg-card px-1 ${PANEL_DRAG_HANDLE} cursor-move`
          : cn(
              "bg-card",
              !inDialog && [
                "rounded-lg border border-border hover:border-border-strong",
                !isLowPower && "transition-colors",
              ],
            ),
        className,
      )}
      style={
        fitContent && visualization?.metadata.contentHeight === "auto"
          ? { maxHeight: fitMaxPx }
          : undefined
      }
    >
      <QueryChain
        queries={visualization?.metadata.acceptsQueries ? panel.queries : []}
        index={0}
        results={[]}
        dataSources={dataSources}
        context={context}
        enabled={seen || eager === true}
        render={(results) => {
          const { fetching } = panelQueryStatus({ results });
          const partial = partialResultNote({ results });
          const height = Math.max(
            0,
            (fitContent ? fitMaxPx : cardHeight) -
              chromeHeight -
              (partial === undefined ? 0 : PANEL_NOTE_PX),
          );
          return (
            <>
              <div
                className={cn(
                  "flex shrink-0 items-center gap-1",
                  headerless ? "absolute right-1 top-1 z-10" : "h-8 px-2",
                  // The dialog's close button sits in this corner.
                  inDialog && !headerless && "pr-8",
                  editing && !chromeless && `${PANEL_DRAG_HANDLE} cursor-move`,
                )}
              >
                {editing && !chromeless && (
                  <GripVertical className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                )}
                {!headerless && (
                  <Subheading className="flex-1">
                    <span className="block truncate" title={panel.title}>
                      {panel.title}
                    </span>
                  </Subheading>
                )}
                {fetching && !isLowPower && (
                  <Spinner className="h-3 w-3 text-muted-foreground" />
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
                  // A flex column, so content with a natural height shrinks to
                  // the panel's maximum and scrolls there.
                  fitContent && "flex flex-col",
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
                      fitContent={fitContent}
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
              {partial !== undefined && (
                <PanelNote tone="warning" className="px-2">
                  {partial}
                </PanelNote>
              )}
            </>
          );
        }}
      />
    </div>
  );
};
