import { defineTourContribution, defineTourChapter } from "@checkstack/tips-common";
import { pluginMetadata } from "./plugin-metadata";
import { telemetryContract } from "./rpc-contract";
import { telemetryRoutes } from "./routes";
import { resolveRoute } from "@checkstack/common";


/** Tour chapters this plugin owns (see `@checkstack/tips-common` `defineTourChapter`). */
export const telemetryTourContribution = defineTourContribution({
  chapters: [
  defineTourChapter({
    plugin: pluginMetadata,
    key: "sources",
    title: "Telemetry sources",
    promise: "Sources connect Checkstack to the places your logs, metrics and traces come from.",
    order: 75,
    since: "1.0.0",
    covers: [telemetryRoutes.routes.sources],
    levels: [
    {
      level: "view",
      gate: telemetryContract.listSources,
      promise: "See where telemetry comes from.",
      steps: [
      {
        id: "sources",
        title: "Open telemetry",
        text: "Settings, Telemetry lists the sources feeding your log, metric and trace streams.",
        anchor: "nav:node:settings",
        route: telemetryRoutes.routes.sources,
      },
      {
        id: "streams",
        title: "Find the streams",
        text: "The same page has a section per signal type with the streams each source writes to.",
        anchor: "nav:node:settings",
      },
      ],
    },
    {
      level: "edit",
      gate: telemetryContract.createSource,
      promise: "See where telemetry comes from, and connect new sources.",
      steps: [
{
        id: "create",
        title: "Add a source",
        text: "Choose a source type, fill in its connection and test it before you save. Derived sources can turn logs into metrics or traces.",
        anchor: "nav:node:settings",
        action: { label: "Open telemetry settings", gate: telemetryContract.createSource, href: resolveRoute(telemetryRoutes.routes.sources) },
      },
],
    },
    ],
  }),
  ],
});
