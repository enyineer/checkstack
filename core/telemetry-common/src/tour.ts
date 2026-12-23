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
        text: "Settings, Telemetry lists the sources feeding your log, metric and trace streams. It appears for people who can change telemetry sources.",
        anchor: navAnchor(IaNodes.settings),
        route: telemetryRoutes.routes.sources,
      },
      {
        id: "streams",
        title: "Find the streams",
        text: "The same page has a section per signal type with the streams each source writes to.",
        anchor: navAnchor(IaNodes.settings),
      },
      {
        id: "create",
        title: "Create a source",
        text: "Choose a source type, fill in its connection and test it before you save. Derived sources can turn logs into metrics or traces.",
        anchor: navAnchor(IaNodes.settings),
        action: { label: "Open telemetry settings", gate: telemetryContract.createSource, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
      ],
    },
    ],
  }),
  ],
});
