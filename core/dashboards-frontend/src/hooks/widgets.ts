import { resolveOptionalText, resolveText } from "@checkstack/common";
import { useMemo } from "react";
import type React from "react";
import {
  DashboardSlot,
  useSlotExtensions,
  type SlotExtensionEntry,
} from "@checkstack/frontend-api";

/** A `DashboardSlot` section offered as a dashboard widget. */
export interface DashboardWidget {
  id: string;
  title: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  defaultSize: { w: number; h: number };
  priority: number;
  extension: SlotExtensionEntry<typeof DashboardSlot>;
}

const DEFAULT_WIDGET_SIZE = { w: 24, h: 8 };

/**
 * Every section contributed to the platform's `DashboardSlot`, as widgets
 * ordered by priority. Any plugin that adds a home section is automatically
 * placeable on dashboards - no dashboards-specific registration needed.
 */
export function useDashboardWidgets(): ReadonlyMap<string, DashboardWidget> {
  const extensions = useSlotExtensions(DashboardSlot);
  return useMemo(() => {
    const widgets = extensions.map(
      (extension): DashboardWidget => ({
        id: extension.id,
        title: resolveText(extension.metadata?.title ?? extension.id),
        description: resolveOptionalText(extension.metadata?.description),
        icon: extension.metadata?.icon,
        defaultSize: extension.metadata?.defaultSize ?? DEFAULT_WIDGET_SIZE,
        priority: extension.metadata?.priority ?? 0,
        extension,
      }),
    );
    widgets.sort((a, b) => a.priority - b.priority || a.title.localeCompare(b.title));
    return new Map(widgets.map((w) => [w.id, w]));
  }, [extensions]);
}
