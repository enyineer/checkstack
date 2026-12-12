import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { logstreamContract } from "./rpc-contract";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import { resolveRoute, IaNodes, navAnchor } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const logstreamTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "logs",
    title: "Logs",
    promise: "Search the logs your systems write and spot repeating messages.",
    order: 70,
    since: "1.0.0",
    levels: [
    {
      level: "view",
      gate: logstreamContract.listStreams,
      promise: "Search logs you can read.",
      steps: [
      {
        id: "search",
        title: "Search logs",
        text: "Open Signals and pick the tab for logs. Filters for environment and time apply to every tab, and the page remembers them in the address.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
        route: telemetryRoutes.routes.signals,
      },
      {
        id: "streams",
        title: "Know your streams",
        text: "A stream is one source of logs. You only see the streams you have access to.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
      },
      ],
    },
    {
      level: "edit",
      gate: logstreamContract.createStream,
      promise: "Search your logs, and create streams that ship logs into Checkstack.",
      steps: [
{
        id: "create",
        title: "Create a stream",
        text: "Create a stream under Settings, Telemetry, give it a name and an environment, and point your collector at it.",
        anchor: navAnchor(IaNodes.settings),
        route: telemetryRoutes.routes.sources,
        action: { label: "Open telemetry settings", gate: logstreamContract.createStream, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
],
    },
    ],
  }),
  ],
});
