import { createRoutes } from "@checkstack/common";

/**
 * Route definitions for the dashboards plugin.
 *
 * - `list`: every dashboard the caller can read, across systems.
 * - `view`: one dashboard (view + in-place edit mode).
 * - `publicView`: a dashboard published to `public`, without the app chrome,
 *   viewable without signing in.
 */
export const dashboardsRoutes = createRoutes("dashboards", {
  list: "/",
  view: "/:dashboardId",
  publicView: "/public/:dashboardId",
});
