import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { statusPageContract } from "./rpc-contract";
import { statusPageRoutes } from "./routes";
import { navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const statusPageTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "pages",
    label: "Status pages",
    promise: "Status pages tell your users what is up, without giving them access.",
    order: 60,
    since: "1.0.0",
    covers: [statusPageRoutes.routes.list],
    levels: [
    {
      level: "view",
      gate: statusPageContract.listStatusPages,
      promise: "See which status pages exist.",
      steps: [
      {
        id: "list",
        title: "Open status pages",
        text: "Status pages lists the pages built for your organization and whether each one is published.",
        anchor: navAnchor(statusPageRoutes.routes.list),
        route: statusPageRoutes.routes.list,
      },
      {
        id: "read",
        title: "See what visitors see",
        text: "A published page shows health, incidents and maintenance for the systems it includes, under its own address.",
        anchor: navAnchor(statusPageRoutes.routes.list),
      },
      ],
    },
    {
      level: "edit",
      gate: statusPageContract.createStatusPage,
      promise: "See which status pages exist, and build and publish your own.",
      steps: [
      {
        id: "create",
        title: "Create a page",
        text: "Choose a name and an address, then add blocks for health, incidents, maintenance and announcements.",
        anchor: navAnchor(statusPageRoutes.routes.list),
        route: statusPageRoutes.routes.list,
        action: { label: "Open status pages", gate: statusPageContract.createStatusPage, href: resolveRoute(statusPageRoutes.routes.list) },
      },
      {
        id: "publish",
        title: "Publish it",
        text: "Publish when the page is ready. It gets an address in Checkstack or uses your own domain, and you can take it offline at any time.",
        anchor: navAnchor(statusPageRoutes.routes.list),
      },
      ],
    },
    ],
  }),
  ],
});
