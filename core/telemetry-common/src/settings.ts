import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { telemetryAccess, telemetryResourceTypes } from "./access";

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
  iconName: "Cable",
  keywords: ["ingest", "otlp", "prometheus", "syslog", "signals"],
  order: 6,
  sections: [
    {
      id: "sources",
      label: "Sources",
      description:
        "Push endpoints, pollers, webhooks and listeners that ingest telemetry into your streams.",
      keywords: ["scrape", "webhook", "push token", "poller"],
      gate: {
        accessRule: telemetryAccess.manage,
        manageCapability: { objectType: telemetryResourceTypes.source },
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
});
