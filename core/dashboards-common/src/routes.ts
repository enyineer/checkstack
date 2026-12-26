import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the dashboards plugin (Explore > Dashboards).
 */
export const dashboardsRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
    list: {
      path: "/",
      ia: {
        parent: IaNodes.explore,
        label: "Dashboards",
        description: "Boards of charts and status for the systems you care about.",
        icon: "LayoutDashboard",
        order: 0,
      },
    },
    // Ad-hoc query (one data-source query without a dashboard). Declared before
    // `view` for readability; static segments outrank `/:dashboardId` anyway.
    explore: {
      path: "/explore",
      ia: { parentRoute: "list", label: "Query" },
    },
    view: {
      path: "/:dashboardId",
      ia: { parentRoute: "list", label: "Dashboard" },
    },
    publicView: {
      path: "/public/:dashboardId",
      ia: { exempt: "public", reason: "Published dashboard for anonymous viewers" },
    },
  },
});
