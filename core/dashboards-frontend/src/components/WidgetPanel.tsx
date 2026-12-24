import React, { useEffect, useRef } from "react";
import {
  GripVertical,
  LayoutTemplate,
  Lock,
  MoveVertical,
  PackageX,
} from "lucide-react";
import { DashboardSlot, ExtensionComponent, pluginRegistry } from "@checkstack/frontend-api";
import {
  WidgetPanelOptionsSchema,
  type Panel,
} from "@checkstack/dashboards-common";
import { Badge, Button, Subheading, Tooltip, cn } from "@checkstack/ui";
import type { DashboardWidget } from "../hooks/widgets";
import {
  PANEL_DRAG_HANDLE,
  PanelMenu,
  type PanelActions,
} from "./DashboardPanel";
import { PanelMessage } from "./option-fields";
import { widgetHeightMode } from "../lib/widget-panels";

/** Resolve a widget panel's `DashboardSlot` section, if installed. */
export function widgetForPanel({
  panel,
  widgets,
}: {
  panel: Panel;
  widgets: ReadonlyMap<string, DashboardWidget>;
}): DashboardWidget | undefined {
  const { widgetId } = WidgetPanelOptionsSchema.parse(panel.options);
  return widgets.get(widgetId);
}

/**
 * Whether a plugin contributes the panel at all. The `widgets` map leaves out
 * what the viewer may not read, which is no reason to say "not installed".
 */
function isInstalled({ panel }: { panel: Panel }): boolean {
  const { widgetId } = WidgetPanelOptionsSchema.parse(panel.options);
  return pluginRegistry
    .getExtensions(DashboardSlot.id)
    .some(({ id }) => id === widgetId);
}

interface WidgetPanelProps extends PanelActions {
  panel: Panel;
  widget: DashboardWidget | undefined;
  editing: boolean;
  /**
   * Reports the widget's natural content height (px) in view mode, so the
   * grid can size the cell to fit. 0 means the widget currently renders
   * nothing (e.g. no announcements) and should take no space.
   */
  onContentHeight?: (px: number) => void;
  /** Switch between fit-to-content and fixed height (edit mode). */
  onHeightModeChange?: (height: "auto" | "fixed") => void;
}

/**
 * A widget panel: one self-contained home section placed on the grid.
 *
 * View mode is chromeless - the section brings its own header and cards. With
 * `auto` height the grid sizes the cell to the content; with `fixed` height
 * the widget keeps its cell and scrolls inside. Either way the content is a
 * CSS size container, so widgets lay themselves out for the CELL's width
 * (`@md:...` variants), not the window's. Edit mode wraps it in a dashed card
 * with a drag handle, the height-mode toggle and the panel menu.
 */
export const WidgetPanel: React.FC<WidgetPanelProps> = ({
  panel,
  widget,
  editing,
  onContentHeight,
  onHeightModeChange,
  ...actions
}) => {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const heightMode = widgetHeightMode({ panel });
  const measure = !editing && heightMode === "auto";

  // Measure the natural height; never report before the first observation, so
  // an unmeasured widget keeps its stored size instead of collapsing.
  useEffect(() => {
    const el = contentRef.current;
    if (!el || !onContentHeight || !measure) return;
    let last = -1;
    const ro = new ResizeObserver(([entry]) => {
      const px = Math.ceil(
        entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height,
      );
      if (px !== last) {
        last = px;
        onContentHeight(px);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [onContentHeight, measure]);

  const body = widget ? (
    <ExtensionComponent extension={widget.extension} />
  ) : isInstalled({ panel }) ? (
    <div className="h-40 rounded-lg border border-border bg-card">
      <PanelMessage
        icon={<Lock className="h-6 w-6" />}
        title="No access"
        description="You do not have access to the data of this panel."
      />
    </div>
  ) : (
    <div className="h-40 rounded-lg border border-border bg-card">
      <PanelMessage
        icon={<PackageX className="h-6 w-6" />}
        title="Panel not installed"
        description="The plugin that provides this panel is not installed."
      />
    </div>
  );

  if (!editing) {
    return (
      <div className="group/panel relative h-full w-full overflow-hidden @container">
        <div
          ref={contentRef}
          className={cn(
            "flow-root space-y-6",
            // Wide content (a table) scrolls sideways instead of being cut off
            // at the panel edge.
            heightMode === "fixed"
              ? "h-full overflow-auto overscroll-contain"
              : "overflow-x-auto",
          )}
        >
          {body}
        </div>
        <div className="absolute right-1 top-1 z-10">
          <PanelMenu {...actions} />
        </div>
      </div>
    );
  }

  const Icon = widget?.icon ?? LayoutTemplate;
  return (
    <div className="group/panel flex h-full w-full flex-col overflow-hidden rounded-lg border border-dashed border-primary/40 bg-card @container">
      <div
        className={cn(
          "flex h-8 shrink-0 cursor-move items-center gap-1.5 border-b border-border px-2",
          PANEL_DRAG_HANDLE,
        )}
      >
        <GripVertical className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
        <Icon className="h-3.5 w-3.5 shrink-0 text-primary" />
        <Subheading className="flex-1">
          <span className="block truncate">{widget?.title ?? panel.title ?? "Ready-made panel"}</span>
        </Subheading>
        <Badge
          variant="secondary"
          className="hidden px-1.5 py-0 text-xs @[16rem]:inline-flex"
        >
          Ready-made
        </Badge>
        {onHeightModeChange && (
          <Tooltip
            content={
              heightMode === "auto"
                ? "Height fits the content. Click to keep the size you set."
                : "Fixed height (scrolls inside). Click to fit the content."
            }
          >
            <Button
              variant="ghost"
              size="sm"
              aria-label={
                heightMode === "auto"
                  ? "Use a fixed height"
                  : "Fit height to content"
              }
              onClick={() =>
                onHeightModeChange(heightMode === "auto" ? "fixed" : "auto")
              }
              onMouseDown={(e) => e.stopPropagation()}
              className="h-6 px-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              {heightMode === "auto" ? (
                <MoveVertical className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5" />
              )}
              <span className="hidden @[20rem]:inline">
                {heightMode === "auto" ? "Fit" : "Fixed"}
              </span>
            </Button>
          </Tooltip>
        )}
        <PanelMenu {...actions} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2 @container">{body}</div>
    </div>
  );
};
