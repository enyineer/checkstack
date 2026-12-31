import { resolveText, type Text } from "@checkstack/common";
import {
  DashboardTemplatePanelsSlot,
  type Panel,
} from "@checkstack/dashboards-common";
import { useSlotExtensions } from "@checkstack/frontend-api";
import { useMemo } from "react";
import { LayoutDashboard, SquareDashed, type LucideIcon } from "lucide-react";

/**
 * Starter layouts offered when creating a dashboard. The dashboards plugin owns
 * the templates; the plugins that own data sources contribute the PANELS
 * (`DashboardTemplatePanelsSlot`), so no contributor's data source id lives
 * here. A panel whose data source is not installed is dropped.
 */
export interface DashboardTemplate {
  id: string;
  label: Text;
  description: Text;
  icon: LucideIcon;
  panels: Panel[];
}

/** The template shells; panels are filled from the slot. */
export const DASHBOARD_TEMPLATE_SHELLS: readonly Omit<DashboardTemplate, "panels">[] = [
  {
    id: "blank",
    label: "Blank",
    description: "Start with an empty canvas and add panels yourself.",
    icon: SquareDashed,
  },
  {
    id: "overview",
    label: "Service overview",
    description:
      "Starter panels: health status, success rate, failures, SLOs and latency.",
    icon: LayoutDashboard,
  },
];

/** Shells combined with contributed panels (pure, tested directly). */
export function buildTemplates({
  contributions,
}: {
  contributions: ReadonlyArray<{ templateId: string; panels: Panel[] }>;
}): DashboardTemplate[] {
  return DASHBOARD_TEMPLATE_SHELLS.map((shell) => ({
    ...shell,
    panels: contributions
      .filter((c) => c.templateId === shell.id)
      .flatMap((c) => c.panels),
  }));
}

/** Every template with the panels the installed plugins contribute. */
export function useDashboardTemplates(): DashboardTemplate[] {
  const extensions = useSlotExtensions(DashboardTemplatePanelsSlot);
  return useMemo(
    () =>
      buildTemplates({
        contributions: extensions.flatMap((extension) =>
          extension.metadata ? [extension.metadata] : [],
        ),
      }),
    [extensions],
  );
}

/** Plain text of a template label for UI strings. */
export function templateLabel({ template }: { template: DashboardTemplate }): string {
  return resolveText(template.label);
}

/**
 * Panels of `template` whose queries all use installed data sources. Static
 * panels (no queries) are always kept; the layout compacts on first render.
 */
export function instantiateTemplate({
  template,
  installedDataSourceIds,
}: {
  template: DashboardTemplate;
  installedDataSourceIds: ReadonlySet<string>;
}): Panel[] {
  return template.panels
    .filter((panel) => panel.queries.every((q) => installedDataSourceIds.has(q.dataSourceId)))
    .map((panel) => structuredClone(panel));
}
