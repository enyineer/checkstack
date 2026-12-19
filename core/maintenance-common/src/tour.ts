import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { maintenanceContract } from "./rpc-contract";
import { maintenanceRoutes } from "./routes";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const maintenanceTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "windows",
    title: "Maintenance",
    promise: "Maintenance windows announce planned work and quiet the noise it causes.",
    order: 45,
    since: "1.0.0",
    covers: [maintenanceRoutes.routes.overview],
    levels: [
    {
      level: "view",
      gate: maintenanceContract.listMaintenances,
      promise: "See planned work before it surprises you.",
      steps: [
      {
        id: "list",
        title: "Open maintenance",
        text: "Maintenance lists upcoming, running and finished windows with the systems they affect.",
        anchor: navAnchor(maintenanceRoutes.routes.overview),
        route: maintenanceRoutes.routes.overview,
      },
      {
        id: "home",
        title: "Spot it on home",
        text: "Systems under maintenance are marked on Home and on their own page, so a planned outage is not mistaken for a failure.",
        anchor: navAnchor(IaNodes.home),
      },
      ],
    },
    {
      level: "operate",
      gate: maintenanceContract.addUpdate,
      promise: "See planned work, and keep a running window up to date.",
      steps: [
{
        id: "update",
        title: "Post updates and close",
        text: "Post an update while the work runs and close the window when it is done.",
        anchor: navAnchor(maintenanceRoutes.routes.overview),
      },
],
    },
    {
      level: "edit",
      gate: maintenanceContract.createMaintenance,
      promise: "See planned work, schedule maintenance windows and keep them up to date.",
      steps: [
{
        id: "schedule",
        title: "Schedule a window",
        text: "Pick the systems and the start and end time. Notifications can be suppressed while the window is running.",
        anchor: navAnchor(maintenanceRoutes.routes.overview),
        route: maintenanceRoutes.routes.overview,
        action: { label: "Open maintenance", gate: maintenanceContract.createMaintenance, href: resolveRoute(maintenanceRoutes.routes.overview) },
      },
],
    },
    ],
  }),
  ],
});
