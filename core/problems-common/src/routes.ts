import { pluginMetadata } from "./plugin-metadata";
import { createRoutes, IaNodes, mergeRoutes, settingsRouteMap } from "@checkstack/common";
import { problemsSettingsPage } from "./settings";

/**
 * Routes of the problems plugin, mounted at `/problems`:
 *
 * - `/problems`: every problem the caller can read (the level-1 Problems entry).
 * - `/problems/:problemId`: the permalink page notifications link to.
 * - `/settings/problems`: retention (derived from `problemsSettingsPage`).
 */
export const problemsRoutes = mergeRoutes(
  createRoutes({
    plugin: pluginMetadata,
    routes: {
      list: {
        path: "/",
        ia: {
          parent: IaNodes.problems,
          label: "Problems",
          icon: "CircleExclamationPoint",
          order: 0,
          keywords: ["open problems", "failing", "alerts", "flapping", "recovering"],
        },
      },
      detail: {
        path: "/:problemId",
        ia: { parentRoute: "list", label: "Problem" },
      },
    },
  }),
  settingsRouteMap(problemsSettingsPage),
);
