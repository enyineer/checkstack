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
        text: "The map draws the systems you can see and the links between them, so you can tell who is affected when something upstream fails.",
        anchor: navAnchor(dependencyRoutes.routes.map),
        route: dependencyRoutes.routes.map,
      },
      {
        id: "warnings",
        title: "Read the warnings",
        text: "A system whose upstream is unhealthy is flagged, so you can start at the cause instead of the symptom.",
        anchor: navAnchor(dependencyRoutes.routes.map),
      },
      ],
    },
    {
      level: "edit",
      gate: dependencyContract.createDependency,
      promise: "See what depends on what, and model how your systems depend on each other.",
      steps: [
{
        id: "link",
        title: "Create a dependency",
        text: "Connect a system to the one it relies on. Impact then flows downstream, and SLO attribution can use it.",
        anchor: navAnchor(dependencyRoutes.routes.map),
      },
],
    },
    ],
  }),
  ],
});
