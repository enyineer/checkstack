import { IaNodes, navAnchor } from "@checkstack/common";
import {
  FIRST_STEPS_CHAPTER_ID,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
} from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { catalogContract } from "./rpc-contract";
import { catalogRoutes, catalogConfigureHref } from "./routes";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const catalogTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "systems",
    title: "Systems",
    promise: "Systems are the services you monitor; everything else attaches to them.",
    order: 20,
    since: "1.0.0",
    covers: [catalogRoutes.routes.home, catalogRoutes.routes.groups, catalogRoutes.routes.environments],
    levels: [
    {
      level: "view",
      gate: catalogContract.listSystems,
      promise: "Find a system and see how it is doing.",
      steps: [
      {
        id: "list",
        title: "Browse systems",
        text: "Systems lists every system you can see with its current health. Open one to see its checks, incidents, SLOs and dashboards in one place.",
        anchor: navAnchor(IaNodes.systems),
        route: catalogRoutes.routes.home,
      },
      {
        id: "groups",
        title: "Use groups",
        text: "Groups bundle systems by team or domain, so you can find the ones you care about quickly.",
        anchor: navAnchor(catalogRoutes.routes.groups),
        route: catalogRoutes.routes.groups,
      },
      ],
    },
    {
      level: "edit",
      gate: catalogContract.createSystem,
      promise: "Find your systems and see how they are doing, and add and organize them.",
      steps: [
{
        id: "add",
        title: "Add a system",
        text: "Register a service you want to monitor. A name is enough to start; owners, links and contacts can come later.",
        anchor: navAnchor(IaNodes.systems),
        route: catalogRoutes.routes.home,
        action: { label: "Add a system", gate: catalogContract.createSystem, href: catalogConfigureHref({ create: true }) },
      },
{
        id: "environments",
        title: "Monitor per environment",
        text: "Environments such as production and staging let one system be checked and reported separately for each.",
        anchor: navAnchor(catalogRoutes.routes.environments),
        route: catalogRoutes.routes.environments,
      },
],
    },
    ],
  }),
  ],
  steps: [
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 10,
      step: {
        id: "add-system",
        title: "Add a system",
        text: "Register the first service you want to monitor. Everything else attaches to it.",
        anchor: navAnchor(IaNodes.systems),
        gate: catalogContract.createSystem,
        action: {
          label: "Add a system",
          gate: catalogContract.createSystem,
          href: catalogConfigureHref({ create: true }),
        },
      },
    }),
  ],
});
