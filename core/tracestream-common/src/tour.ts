import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { tracestreamContract } from "./rpc-contract";
import { telemetryRoutes } from "@checkstack/telemetry-common";
import { resolveRoute, IaNodes, navAnchor } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const tracestreamTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "traces",
    label: "Traces",
    promise: "Follow a request across services to see where time goes.",
    order: 72,
    since: "1.0.0",
    levels: [
    {
      level: "view",
      gate: tracestreamContract.listStreams,
      promise: "Search traces you can read.",
      steps: [
      {
        id: "search",
        title: "Search traces",
        text: "Open Explore > Logs, metrics and traces, and pick Traces. The environment and the time you choose stay when you switch to another tab.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
        route: telemetryRoutes.routes.signals,
      },
      {
        id: "streams",
        title: "Know your streams",
        text: "A stream is one source of traces. You only see the streams you have access to.",
        anchor: navAnchor(telemetryRoutes.routes.signals),
      },
      ],
    },
    {
      level: "edit",
      gate: tracestreamContract.createStream,
      promise: "Search your traces, and create streams that ship traces into Checkstack.",
      steps: [
{
        id: "create",
        title: "Create a stream",
        text: "Add a stream under Settings, Telemetry, and give it a name and an environment. The page then shows how to send data to it.",
        anchor: navAnchor(IaNodes.settings),
        route: telemetryRoutes.routes.sources,
        action: { label: "Open telemetry settings", gate: tracestreamContract.createStream, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
],
    },
    ],
  }),
  ],
});
