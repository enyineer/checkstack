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
    id: "checks",
    label: "Health checks",
    promise: "Health checks look at your systems on a schedule and tell you how they are doing.",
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
        text: "Open Systems and pick one. Its page shows the latest result of each check and how it changed over time.",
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
        text: "Choose what to look at, such as a web page or a port, and how often. Then pick the systems it should watch.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
        action: { label: "Open health checks", gate: healthCheckContract.createConfiguration, href: resolveRoute(healthcheckRoutes.routes.config) },
      },
      {
        id: "assign",
        title: "Assign it to systems",
        text: "Choose the systems the check should watch. One check can watch many systems.",
        anchor: navAnchor(IaNodes.monitors),
        route: healthcheckRoutes.routes.config,
      },
      {
        id: "assert",
        title: "Decide when a check passes",
        text: "Say what a good result looks like, for example a status code of 200 or an answer within one second.",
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
        title: "Add a health check",
        text: "Let Checkstack look at your system on a schedule. When something is wrong, you see it on Home.",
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
