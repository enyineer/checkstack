import {
  HomeViewSlot,
  IaLandingStatSlot,
  createFrontendPlugin,
  createSlotExtension,
} from "@checkstack/frontend-api";
import { LayoutDashboard } from "lucide-react";
import { WallLinkViewSlot } from "@checkstack/triage-common";
import { WallDashboardPicker } from "./components/WallDashboardPicker";
import { dashboardsSystemHubExtensions } from "./system-hub";
import {
  dashboardsAccess,
  dashboardsResourceTypes,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { builtinVisualizations } from "./visualizations/builtins";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { dashboardsTourContribution } from "@checkstack/dashboards-common";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: dashboardsRoutes.routes.list,
      load: () =>
        import("./pages/DashboardsListPage").then((m) => ({ default: m.DashboardsListPage })),
      // Read-gated (default rule); creating is gated per system in the page.
      // A team that may build dashboards (or manage a system) reaches it too.
      accessRule: dashboardsAccess.dashboard.read,
      manageCapability: {
        objectType: dashboardsResourceTypes.dashboard,
        parentType: catalogResourceTypes.system,
      },
      nav: { icon: LayoutDashboard },
    },
    {
      // Ad-hoc query ("Open as query" from Explore > Signals). Read-gated like
      // the list; "Save to dashboard" is gated on the create procedure.
      route: dashboardsRoutes.routes.explore,
      load: () =>
        import("./pages/ExploreQueryPage").then((m) => ({
          default: m.ExploreQueryPage,
        })),
      accessRule: dashboardsAccess.dashboard.read,
      manageCapability: {
        objectType: dashboardsResourceTypes.dashboard,
        parentType: catalogResourceTypes.system,
      },
      scope: { time: true },
    },
    {
      route: dashboardsRoutes.routes.view,
      load: () => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
      accessRule: dashboardsAccess.dashboard.read,
      // getDashboard is type-scoped: a team grant on this dashboard opens it.
      manageCapability: { objectType: dashboardsResourceTypes.dashboard },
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
      chrome: "none",
    },
  ],
  apis: [],
  extensions: [
    tourChaptersExtension({ id: "dashboards.tour", contribution: dashboardsTourContribution }),
    // Built-in panel types go through the same slot third-party plugins use.
    ...builtinVisualizations,
    // "N dashboards" on the Explore landing card.
    createSlotExtension(IaLandingStatSlot, {
      id: "dashboards.landing-stat",
      metadata: { routeIds: ["dashboards.list"] },
      load: () =>
        import("./components/DashboardsLandingStat").then((m) => ({
          default: m.DashboardsLandingStat,
        })),
    }),
    // Home's "Dashboard" view: the configurable home dashboard. The triage
    // queue (triage plugin) is the default view; users switch with
    // `/?view=dashboard` or the view switch.
    createSlotExtension(HomeViewSlot, {
      id: "dashboards.home-view",
      metadata: { id: "dashboard", title: "Dashboard", order: 10 },
      load: () =>
        import("./pages/HomePage").then((m) => ({ default: m.HomePage })),
    }),
    // Wall links to a dashboard: the create dialog's picker and the kiosk
    // renderer of the anonymous wall page (triage owns the slot).
    createSlotExtension(WallLinkViewSlot, {
      id: "dashboards.wall-link-view",
      metadata: {
        view: "dashboard",
        label: "Dashboard",
        order: 10,
        TargetPicker: WallDashboardPicker,
      },
      load: () =>
        import("./components/DashboardWallView").then((m) => ({
          default: m.DashboardWallView,
        })),
    }),
    // System hub: Dashboards tab.
    ...dashboardsSystemHubExtensions,
  ],
});
