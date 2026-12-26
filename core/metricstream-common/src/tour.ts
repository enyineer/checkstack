import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { metricstreamContract } from "./rpc-contract";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import { resolveRoute, IaNodes, navAnchor } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const metricstreamTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "metrics",
    label: "Metrics",
    promise: "Explore the numbers your systems report over time.",
    order: 71,
    since: "1.0.0",
    levels: [
    {
      level: "view",
      gate: metricstreamContract.listStreams,
      promise: "Search metrics you can read.",
      steps: [
      {
        id: "search",
        title: "Search metrics",
        text: "Open Explore > Logs, metrics and traces, and pick Metrics. The environment and the time you choose stay when you switch to another tab.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
        route: telemetryRoutes.routes.signals,
      },
      {
        id: "streams",
        title: "Know your streams",
        text: "A stream is one source of metrics. You only see the streams you have access to.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
      },
      ],
    },
    {
      level: "edit",
      gate: metricstreamContract.createStream,
      promise: "Search your metrics, and create streams that ship metrics into Checkstack.",
      steps: [
{
        id: "create",
        title: "Create a stream",
        text: "Add a stream under Settings, Telemetry, and give it a name and an environment. The page then shows how to send data to it.",
        anchor: navAnchor(IaNodes.settings),
        route: telemetryRoutes.routes.sources,
        action: { label: "Open telemetry settings", gate: metricstreamContract.createStream, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
],
    },
    ],
  }),
  ],
});
