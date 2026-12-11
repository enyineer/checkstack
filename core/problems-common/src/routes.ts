import { createRoutes, IaNodes, mergeRoutes, settingsRouteMap } from "@checkstack/common";
import { problemsSettingsPage } from "./settings";

/**
 * Routes of the problems plugin, mounted at `/problems`:
 *
 * - `/problems`: every problem the caller can read (listed under Incidents).
 * - `/problems/:problemId`: the permalink page notifications link to.
 * - `/settings/problems`: retention (derived from `problemsSettingsPage`).
 */
export const problemsRoutes = mergeRoutes(
  createRoutes("problems", {
    list: {
      path: "/",
      ia: {
        parent: IaNodes.incidents,
        label: "Problems",
        icon: "CircleAlert",
        order: 1,
        keywords: ["open problems", "failing", "alerts", "flapping", "recovering"],
      },
    },
    detail: {
      path: "/:problemId",
      ia: { parentRoute: "list", label: "Problem" },
    },
  }),
  settingsRouteMap(problemsSettingsPage),
);
