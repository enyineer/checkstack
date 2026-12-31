import {
  HomeSectionSlot,
  IaLandingStatSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { defineTourChapters } from "@checkstack/tips-common";
import { PUBLIC_GATE } from "@checkstack/common";
import { WallLinkViewSlot } from "@checkstack/triage-common";
import { AuthApi } from "@checkstack/auth-common";
import { CatalogApi } from "@checkstack/catalog-common";
import { WallDashboardName, WallDashboardPicker } from "./components/WallDashboardPicker";
import { dashboardsSystemHubExtensions } from "./system-hub";
import { dashboardsIndexGate } from "./gates";
import {
  DASHBOARD_WALL_VIEW,
  DashboardWallScopeSchema,
  dashboardsContract,
  dashboardsResourceTypes,
  dashboardsRoutes,
  pluginMetadata,
} from "@checkstack/dashboards-common";
import { builtinVisualizations } from "./visualizations/builtins";
import { dashboardsTourContribution } from "@checkstack/dashboards-common";

const ext = extensionScope({ plugin: pluginMetadata });


export default createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: dashboardsRoutes.routes.list,
      load: () =>
        import("./pages/DashboardsListPage").then((m) => ({ default: m.DashboardsListPage })),
      // Read-gated (default rule); creating is gated per system in the page.
      // A team that may build dashboards (or manage a system) reaches it too.
      gate: dashboardsIndexGate,
    },
    {
      // Ad-hoc query ("Open as query" from Explore > Signals). Read-gated like
      // the list; "Create dashboard" is gated on the create procedure.
      route: dashboardsRoutes.routes.explore,
      load: () =>
        import("./pages/ExploreQueryPage").then((m) => ({
          default: m.ExploreQueryPage,
        })),
      gate: dashboardsIndexGate,
      scope: { time: true },
    },
    {
      route: dashboardsRoutes.routes.view,
      load: () => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })),
      // getDashboard is type-scoped: a team grant on this dashboard opens it.
      // Uses the global time range; supports wall (kiosk) mode; starrable.
      gate: { procedure: dashboardsContract.getDashboard },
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
      gate: PUBLIC_GATE,
      chrome: "none",
    },
  ],
  extensions: [
    defineTourChapters({ scope: ext, contribution: dashboardsTourContribution }),
    // Built-in panel types go through the same slot third-party plugins use.
    ...builtinVisualizations,
    // "N dashboards" on the Explore landing card.
    ext.slot(IaLandingStatSlot, {
      id: "landing-stat",
      metadata: { routeIds: ["dashboards.list"] },
      reads: [dashboardsContract.listDashboards],
      load: () =>
        import("./components/DashboardsLandingStat").then((m) => ({
          default: m.DashboardsLandingStat,
        })),
    }),
    // Home's "Your dashboards" section, below the triage list: the
    // dashboards the user pinned (or the ones pinned for everyone). Every
    // signed-in user may pin; guests see nothing from it.
    ext.slot(HomeSectionSlot, {
      id: "pinned-dashboards",
      // Lower band: folds to one line while Home is red; hideable.
      metadata: {
        id: "pinned-dashboards",
        order: 520,
        band: "lower",
        title: "Your dashboards",
      },
      // The pins (signed-in only) are the section; the list feeds the picker,
      // each pinned grid reads its dashboard and the settings its roles.
      reads: [dashboardsContract.getHomePins],
      // The grid's settings dialog (sharing, team access) reads auth and
      // catalog data; none of it gates the section.
      optionalReads: [
        dashboardsContract.listDashboards,
        dashboardsContract.getDashboard,
        dashboardsContract.getPublicAccessGaps,
        CatalogApi.contract.listSystems,
        AuthApi.contract.getRoles,
        AuthApi.contract.canManageObjectAccess,
        AuthApi.contract.explainAccess,
        AuthApi.contract.getMyTeams,
        AuthApi.contract.getTeams,
        AuthApi.contract.listObjectRelations,
        AuthApi.contract.listObjectRelationsBulk,
        AuthApi.contract.resolveResourceNames,
      ],
      load: () =>
        import("./components/PinnedDashboardsSection").then((m) => ({
          default: m.PinnedDashboardsSection,
        })),
    }),
    // Wall links to a dashboard: the create dialog's picker and the kiosk
    // renderer of the anonymous wall page (triage owns the slot).
    ext.slot(WallLinkViewSlot, {
      id: "wall-link-view",
      // Only the create dialog's picker lists dashboards; the anonymous wall
      // renderer reads none, so it must not be gated on the list.
      optionalReads: [dashboardsContract.listDashboards],
      metadata: {
        viewId: DASHBOARD_WALL_VIEW,
        label: "Dashboard",
        order: 10,
        scopeOf: ({ targetId }) => ({ kind: "dashboard", dashboardId: targetId }),
        targetIdOf: ({ scope }) =>
          DashboardWallScopeSchema.safeParse(scope).data?.dashboardId,
        TargetPicker: WallDashboardPicker,
        TargetName: WallDashboardName,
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
