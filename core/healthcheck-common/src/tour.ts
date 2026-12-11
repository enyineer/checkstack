import {
  FIRST_STEPS_CHAPTER_ID,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
} from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { healthCheckContract } from "./rpc-contract";
import { healthcheckRoutes } from "./routes";
import { IaNodes, navAnchor, resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const healthcheckTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "checks",
    title: "Health checks",
    promise: "Health checks probe your systems on a schedule and report their state.",
    order: 30,
    since: "1.0.0",
    covers: [healthcheckRoutes.routes.config, healthcheckRoutes.routes.healthChecks],
    levels: [
    {
      level: "view",
      gate: healthCheckContract.getSystemHealthStatus,
      promise: "See how your systems are doing.",
      steps: [
      {
        id: "status",
        title: "Read a system's health",
        text: "A system's page shows the latest result of each of its checks and how it changed over time.",
        anchor: navAnchor(IaNodes.systems),
      },
      {
        id: "checks",
        title: "See the checks",
        text: "Monitors lists the health checks that exist and the systems each one watches.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
      },
      ],
    },
    {
      level: "operate",
      gate: healthCheckContract.pauseConfiguration,
      promise: "See how your systems are doing, and pause checks during work.",
      steps: [
{
        id: "pause",
        title: "Pause a check",
        text: "Pause a check while you work on a system so it stops reporting failures, then resume it when you are done.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
      },
],
    },
    {
      level: "edit",
      gate: healthCheckContract.createConfiguration,
      promise: "See how your systems are doing, pause checks, and create and assign new ones.",
      steps: [
      {
        id: "create",
        title: "Create a health check",
        text: "Pick a strategy such as HTTP or TCP, set how often it runs, and save. A health check becomes useful once it is assigned to a system.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
        action: { label: "Open health checks", gate: healthCheckContract.createConfiguration, href: resolveRoute(healthcheckRoutes.routes.config) },
      },
      {
        id: "assign",
        title: "Assign it to systems",
        text: "Assign the check to the systems it should watch. One check can watch many systems.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
      },
      {
        id: "assert",
        title: "Decide what is healthy",
        text: "Add assertions on the metrics a check collects, such as the status code or the response time, so a result is judged the way you expect.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
      },
      ],
    },
    ],
  }),
  ],
  steps: [
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 20,
      step: {
        id: "attach-check",
        title: "Attach a health check",
        text: "Create a health check and assign it to the system so Checkstack watches it and surfaces problems on Home.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
        gate: healthCheckContract.createConfiguration,
        action: {
          label: "Open health checks",
          gate: healthCheckContract.createConfiguration,
          href: resolveRoute(healthcheckRoutes.routes.config),
        },
      },
    }),
  ],
});
