import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { navAnchor } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { dependencyContract } from "./rpc-contract";
import { dependencyRoutes } from "./routes";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const dependencyTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "map",
    label: "Dependencies",
    promise: "Dependencies show which systems rely on each other.",
    order: 22,
    since: "1.0.0",
    covers: [dependencyRoutes.routes.map],
    levels: [
    {
      level: "view",
      gate: dependencyContract.listDependencies,
      promise: "See what depends on what.",
      steps: [
      {
        id: "map",
        title: "Open the dependency map",
        text: "The map draws the systems you can see and the links between them, so you can tell who is affected when one of them fails.",
        anchor: navAnchor(dependencyRoutes.routes.map),
        route: dependencyRoutes.routes.map,
      },
      {
        id: "warnings",
        title: "Read the warnings",
        text: "A system is marked when something it relies on is down, so you can start at the cause.",
        anchor: navAnchor(dependencyRoutes.routes.map),
      },
      ],
    },
    {
      level: "edit",
      gate: dependencyContract.createDependency,
      promise: "See what depends on what, and connect the systems that rely on each other.",
      steps: [
{
        id: "link",
        title: "Connect two systems",
        text: "Say which system relies on which. When one fails, Checkstack shows who else is affected.",
        anchor: navAnchor(dependencyRoutes.routes.map),
      },
],
    },
    ],
  }),
  ],
});
