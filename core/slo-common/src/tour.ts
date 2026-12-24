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
    id: "objectives",
    label: "SLOs",
    promise: "SLOs set a target for a system and show how much downtime is left.",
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
        text: "SLOs lists every target with its status and how much downtime is left.",
        anchor: navAnchor(sloRoutes.routes.overview),
        route: sloRoutes.routes.overview,
      },
      {
        id: "budget",
        title: "Read the downtime left",
        text: "It says how much longer a system may be down before it misses its target.",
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
        text: "Choose the system, how much of the time it should be up, and over how many days to measure it.",
        anchor: navAnchor(sloRoutes.routes.overview),
        route: sloRoutes.routes.overview,
        action: { label: "New SLO", gate: sloContract.createObjective, href: resolveRoute(sloRoutes.routes.create) },
      },
],
    },
    ],
  }),
  ],
});
