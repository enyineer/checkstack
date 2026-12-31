import { z } from "zod";

import type { RpcClient } from "@checkstack/backend-api";
import { DashboardsApi, pluginMetadata } from "@checkstack/dashboards-common";
import {
  defineEmbedWidget,
  type WidgetExtensionPoint,
  clipLabel,
} from "@checkstack/embed-backend-api";

/**
 * The dashboards-owned embed widget.
 *
 * "Any saved dashboard can be placed as a widget" (critique m6) is realized as a
 * dashboards -> platform contribution: the dashboards plugin owns the widget and
 * resolves the viewer's saved dashboards, so the embed platform never imports
 * the dashboards package. A dashboard surfaces as its title, its tags and a
 * deep link into Checkstack; the host renders the list with its own components.
 */

const dashboardsSchema = z.object({
  dashboards: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        subtitle: z.string().min(1).max(200).optional(),
      }),
    )
    .max(50),
});

async function resolveDashboards(
  rpcClient: RpcClient,
): Promise<z.infer<typeof dashboardsSchema>> {
  const { dashboards } = await rpcClient.forPlugin(DashboardsApi).listDashboards();
  return {
    dashboards: dashboards.slice(0, 50).map((dashboard) => ({
      title: dashboard.title,
      ...(dashboard.tags.length > 0 ? { subtitle: clipLabel({ text: dashboard.tags.join(", ") }) } : {}),
    })),
  };
}

const savedDashboardsWidget = defineEmbedWidget({
  plugin: pluginMetadata,
  id: "saved",
  surface: "home",
  // Dashboards belong to no system; the list is filtered by the viewer's own read.
  viewerScoped: true,
  label: "Your dashboards",
  description: "The saved dashboards you can open.",
  appliesTo: {},
  dataSource: { procedure: "dashboards.listDashboards", inputMapping: {} },
  layout: {
    version: 1,
    root: {
      type: "stack",
      children: [
        { type: "icon", name: "layout-dashboard", accent: "brand" },
        { type: "list", items: { path: "dashboards" }, maxItems: 10 },
      ],
    },
    empty: {
      title: "No dashboards",
      text: "Build a dashboard in Checkstack to place it here.",
    },
  },
  dtoSchema: dashboardsSchema,
  async resolve({ context }) {
    return resolveDashboards(context.userClient);
  },
});

/** Register the dashboards-owned embed widget. */
export function registerDashboardsEmbedWidgets(ext: WidgetExtensionPoint): void {
  ext.register(savedDashboardsWidget);
}
