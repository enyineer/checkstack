import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { sloContract } from "./rpc-contract";
import { sloRoutes } from "./routes";
import { navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const sloTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "objectives",
    title: "SLOs",
    promise: "SLOs set a reliability target and show how much error budget is left.",
    order: 50,
    since: "1.0.0",
    covers: [sloRoutes.routes.overview],
    levels: [
    {
      level: "view",
      gate: sloContract.listObjectives,
      promise: "See whether systems meet their targets.",
      steps: [
      {
        id: "list",
        title: "Open SLOs",
        text: "SLOs lists every objective with its current status and remaining error budget.",
        anchor: navAnchor(sloRoutes.routes.overview),
        route: sloRoutes.routes.overview,
      },
      {
        id: "budget",
        title: "Read the error budget",
        text: "The error budget is how much downtime a target still allows in its window. When it runs out, the objective is breached.",
        anchor: navAnchor(sloRoutes.routes.overview),
      },
      ],
    },
    {
      level: "edit",
      gate: sloContract.createObjective,
      promise: "See whether systems meet their targets, and set new ones.",
      steps: [
{
        id: "create",
        title: "Create an SLO",
        text: "Choose the system, the availability you promise and the rolling window to measure it over.",
        anchor: navAnchor(sloRoutes.routes.overview),
        route: sloRoutes.routes.overview,
        action: { label: "Open SLOs", gate: sloContract.createObjective, href: resolveRoute(sloRoutes.routes.overview) },
      },
],
    },
    ],
  }),
  ],
});
