import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes } from "@checkstack/common";

/**
 * Route definitions for the dependency plugin (Systems > Dependency map).
 */
export const dependencyRoutes = createRoutes({
  plugin: pluginMetadata,
  mount: "/systems",
  routes: {
    map: {
      path: "/map",
      ia: {
        parent: IaNodes.systems,
        label: "Dependency map",
        icon: "GitBranch",
        order: 1,
        keywords: ["topology", "graph", "upstream", "downstream"],
      },
      legacy: ["/dependency/map"],
    },
  },
});
