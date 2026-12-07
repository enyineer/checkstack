import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the dashboards plugin (Explore > Dashboards).
 */
export const dashboardsRoutes = createRoutes("dashboards", {
  list: {
    path: "/",
    ia: { parent: IaNodes.explore, label: "Dashboards", order: 0 },
  },
  view: {
    path: "/:dashboardId",
    ia: { parentRoute: "dashboards.list", label: "Dashboard" },
  },
  publicView: {
    path: "/public/:dashboardId",
    ia: { exempt: "public", reason: "Published dashboard for anonymous viewers" },
  },
});
