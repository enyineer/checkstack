import { navAnchor } from "@checkstack/common";
import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { problemsContract } from "./rpc-contract";
import { problemsRoutes } from "./routes";

/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const problemsTourContribution = defineTourContribution({
  chapters: [
    defineTourChapter({
      plugin: pluginMetadata,
      key: "problems",
      title: "Problems",
      promise: "A problem is one thing going wrong, from its start to its end.",
      order: 12,
      since: "1.0.0",
      covers: [problemsRoutes.routes.list],
      levels: [
        {
          level: "view",
          gate: problemsContract.listProblems,
          promise: "See what is going wrong and what was wrong before.",
          steps: [
            {
              id: "list",
              title: "Open the problems page",
              text: "Problems lists everything going wrong that you can see: failing checks, anomalies, breached objectives, offline satellites and more. Switch between open and closed ones.",
              anchor: navAnchor(problemsRoutes.routes.list),
              route: problemsRoutes.routes.list,
            },
            {
              id: "permalink",
              title: "Read one problem",
              text: "Open a problem to see what was known when it started next to what is known now, its timeline and whether it keeps coming back. Notifications link to this page.",
              anchor: navAnchor(problemsRoutes.routes.list),
            },
          ],
        },
      ],
    }),
  ],
});
