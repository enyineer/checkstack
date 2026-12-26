import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { telemetryContract } from "./rpc-contract";
import { telemetryRoutes } from "./routes";
import { resolveRoute, IaNodes, navAnchor } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const telemetryTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    id: "sources",
    label: "Telemetry sources",
    promise: "Sources connect Checkstack to the places your logs, metrics and traces come from.",
    order: 75,
    since: "1.0.0",
    covers: [telemetryRoutes.routes.sources],
    levels: [
    {
      level: "edit",
      gate: telemetryContract.createSource,
      promise: "See where telemetry comes from, and connect new sources.",
      steps: [
      {
        id: "sources",
        title: "Open telemetry",
        text: "Settings, Telemetry lists the places your logs, metrics and traces come from.",
        anchor: navAnchor(IaNodes.settings),
        route: telemetryRoutes.routes.sources,
      },
      {
        id: "streams",
        title: "Find the streams",
        text: "The same page lists your streams for logs, metrics and traces, and which source fills each one.",
        anchor: navAnchor(IaNodes.settings),
      },
      {
        id: "create",
        title: "Create a source",
        text: "Choose where the data comes from, fill in the connection and test it before you save.",
        anchor: navAnchor(IaNodes.settings),
        action: { label: "Open telemetry settings", gate: telemetryContract.createSource, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
      ],
    },
    ],
  }),
  ],
});
