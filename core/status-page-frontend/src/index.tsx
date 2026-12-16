import React from "react";
import { createFrontendPlugin } from "@checkstack/frontend-api";
import { PUBLIC_GATE } from "@checkstack/common";
import {
  pluginMetadata,
  statusPageRoutes,
  statusPublicRoutes,
  statusPageContract,
  defineStatusWidgetEditorPart,
  eventFeedScopeEditorPart,
} from "@checkstack/status-page-common";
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

/** The event-feed scope tree, loaded with the builder that renders it. */
const EventFeedScopeEditor = React.lazy(() =>
  import("./components/EventFeedScopeEditor").then((m) => ({
    default: m.EventFeedScopeEditor,
  })),
);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  tour: { contribution: statusPageTourContribution },
  extensions: [
    // The scope tree of the event-feed widgets (incidents, maintenance, and
    // any widget built on `eventFeedWidgetConfigSchema`).
    defineStatusWidgetEditorPart({
      id: "statuspage.event-feed-scope.editor",
      part: eventFeedScopeEditorPart,
      component: EventFeedScopeEditor,
    }),
  ],
  routes: [
    {
      route: statusPageRoutes.routes.list,
      load: () =>
        import("./pages/StatusPagesListPage").then((m) => ({
          default: m.StatusPagesListPage,
        })),
      // `listStatusPages` post-filters by the caller's grants (`listFilter`), so a
      // team grant on a page opens the list without the global read rule.
      gate: { procedure: statusPageContract.listStatusPages },
    },
    {
      // The one-page "New status page" editor; saving lands in the builder.
      route: statusPageRoutes.routes.create,
      load: () =>
        import("./pages/StatusPageCreatePage").then((m) => ({
          default: m.StatusPageCreatePage,
        })),
      // Create-capability gate: global manage holders and team-scoped
      // creators both reach it.
      gate: { procedure: statusPageContract.createStatusPage },
    },
    {
      route: statusPageRoutes.routes.builder,
      load: () =>
        import("./pages/StatusPageBuilderPage").then((m) => ({
          default: m.StatusPageBuilderPage,
        })),
      // Team-scoped: creating/managing a status page via a team unlocks the
      // builder even without the global manage rule.
      gate: { procedure: statusPageContract.updateStatusPage },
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
      gate: PUBLIC_GATE,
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
      gate: PUBLIC_GATE,
      chrome: "none",
    },
    {
      // PUBLIC maintenance detail page.
      route: statusPublicRoutes.routes.maintenance,
      load: () =>
        import("./pages/PublicEventDetailPage").then((m) => ({
          default: m.PublicMaintenanceDetailPage,
        })),
      gate: PUBLIC_GATE,
      chrome: "none",
    },
  ],
});
