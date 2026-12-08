import {
  HomeViewSlot,
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { LayoutDashboard } from "lucide-react";
import { SystemDetailsSlot } from "@checkstack/catalog-common";
import {
  dashboardsAccess,
  dashboardsResourceTypes,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { builtinVisualizations } from "./visualizations/builtins";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: dashboardsRoutes.routes.list,
      load: () =>
        import("./pages/DashboardsListPage").then((m) => ({ default: m.DashboardsListPage })),
      title: "Dashboards",
      // Read-gated (default rule); creating is gated per system in the page.
      accessRule: dashboardsAccess.dashboard.read,
      nav: { icon: LayoutDashboard },
    },
    {
      route: dashboardsRoutes.routes.view,
      load: () => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
      title: "Dashboard",
      accessRule: dashboardsAccess.dashboard.read,
      // Uses the global time range; supports wall (kiosk) mode; starrable.
      scope: { time: true },
      kiosk: true,
      recent: {
        resourceType: dashboardsResourceTypes.dashboard,
        idParam: "dashboardId",
      },
    },
    {
      // PUBLIC view of a dashboard published to `public`: no app chrome, no
      // sign-in. The single endpoint it calls enforces the visibility.
      route: dashboardsRoutes.routes.publicView,
      load: () =>
        import("./pages/PublicDashboardPage").then((m) => ({ default: m.PublicDashboardPage })),
      title: "Dashboard",
      chrome: "none",
    },
  ],
  apis: [],
  extensions: [
    // Built-in panel types go through the same slot third-party plugins use.
    ...builtinVisualizations,
    // Home's "Dashboard" view: the configurable home dashboard. The triage
    // queue (triage plugin) is the default view; users switch with
    // `/?view=dashboard` or the view switch.
    createSlotExtension(HomeViewSlot, {
      id: "dashboards.home-view",
      metadata: { id: "dashboard", title: "Dashboard", order: 10 },
      load: () =>
        import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
    }),
    createSlotExtension(SystemDetailsSlot, {
      id: "dashboards.system-details.card",
      load: () =>
        import("./components/SystemDashboardsCard").then((m) => ({
          default: m.SystemDashboardsCard,
        })),
    }),
  ],
});
