import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { telemetryContract } from "./rpc-contract";

/**
 * Settings > Organization > Telemetry (`/settings/telemetry`). Sources are
 * this plugin's; the log, metric and trace stream lists are contributed by the
 * stream plugins (`*SettingsSection`) and own their routes.
 */
export const telemetrySettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "telemetry",
  group: "organization",
  label: "Telemetry",
  description:
    "Where logs, metrics and traces come in (sources) and the streams they land in.",
  icon: "Cable",
  routes: {
    page: "sources",
    section: "section",
    legacy: ["/telemetry/sources", "/settings/telemetry-sources"],
  },
  keywords: ["ingest", "otlp", "prometheus", "syslog", "signals"],
  order: 6,
  sections: [
    {
      id: "sources",
      label: "Sources",
      description:
        "Push endpoints, pollers, webhooks and listeners that ingest telemetry into your streams.",
      keywords: ["scrape", "webhook", "push token", "poller"],
      // Lists the sources: open to whoever may create or change one.
      gate: {
        any: [
          { procedure: telemetryContract.createSource },
          { procedure: telemetryContract.updateSource },
        ],
      },
      aiTools: [
        "telemetry.listSourceTypes",
        "telemetry.listSources",
        "telemetry.getSource",
        "telemetry.createSource",
        "telemetry.updateSource",
        "telemetry.deleteSource",
        "telemetry.testSourceConfig",
      ],
    },
  ],
  // The full-page source editor, below the Sources list in the breadcrumbs.
  // `source/...` rather than `sources/...`: a sub-route may not start with a
  // section id (`sources`), they share one namespace.
  subRoutes: [
    {
      path: "/source/new",
      label: "New source",
      key: "sourceCreate",
      gate: { procedure: telemetryContract.createSource },
    },
    {
      path: "/source/:sourceId",
      label: "Source",
      key: "sourceEdit",
      gate: { procedure: telemetryContract.updateSource },
    },
  ],
});
