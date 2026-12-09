import { createFrontendPlugin } from "@checkstack/frontend-api";
import { MonitorCheck } from "lucide-react";
import {
  pluginMetadata,
  statusPageRoutes,
  statusPublicRoutes,
  statusPageAccess,
  statusPageResourceTypes,
} from "@checkstack/status-page-common";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { statusPageTourContribution } from "@checkstack/status-page-common";

// Re-exported for the separate custom-domain public bundle (core/frontend's
// public-app), which renders the page WITHOUT the admin app or its router,
// driving the slug from `/api/config` instead of the URL. The bundle also
// provides `RendererRemotesProvider` so third-party widget renderers load on
// custom domains.
export { PublicStatusPageView } from "./pages/PublicStatusPage";
export {
  PublicIncidentDetailView,
  PublicMaintenanceDetailView,
} from "./pages/PublicEventDetailPage";
export { type BuildDetailHref } from "./renderers";
export {
  RendererRemotesProvider,
  useLoadRendererRemotes,
  type LoadRendererRemotes,
} from "./remote-renderers";

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [tourChaptersExtension({ id: "status-page.tour", contribution: statusPageTourContribution })],
  routes: [
    {
      route: statusPageRoutes.routes.list,
      load: () =>
        import("./pages/StatusPagesListPage").then((m) => ({
          default: m.StatusPagesListPage,
        })),
      accessRule: statusPageAccess.page.read,
      // `listStatusPages` post-filters by the caller's grants (`listKey`), so a
      // team grant on a page opens the list without the global read rule.
      manageCapability: { objectType: statusPageResourceTypes.page },
      nav: { icon: MonitorCheck },
    },
    {
      route: statusPageRoutes.routes.builder,
      load: () =>
        import("./pages/StatusPageBuilderPage").then((m) => ({
          default: m.StatusPageBuilderPage,
        })),
      accessRule: statusPageAccess.page.manage,
      // Team-scoped: creating/managing a status page via a team unlocks the
      // builder even without the global manage rule.
      manageCapability: { objectType: statusPageResourceTypes.page },
    },
    {
      // PUBLIC: no access rule -> renders for anonymous visitors. `standalone`
      // renders it WITHOUT the admin chrome (no sidebar/header/command palette).
      // Only calls the single public endpoint, which enforces published +
      // visibility + the field allow-list server-side.
      route: statusPublicRoutes.routes.page,
      load: () =>
        import("./pages/PublicStatusPage").then((m) => ({
          default: m.PublicStatusPage,
        })),
      chrome: "none",
    },
    {
      // PUBLIC incident detail page (linked from the incidents widget). Gated
      // server-side to items the page's published widgets actually surface.
      route: statusPublicRoutes.routes.incident,
      load: () =>
        import("./pages/PublicEventDetailPage").then((m) => ({
          default: m.PublicIncidentDetailPage,
        })),
      chrome: "none",
    },
    {
      // PUBLIC maintenance detail page.
      route: statusPublicRoutes.routes.maintenance,
      load: () =>
        import("./pages/PublicEventDetailPage").then((m) => ({
          default: m.PublicMaintenanceDetailPage,
        })),
      chrome: "none",
    },
  ],
});
