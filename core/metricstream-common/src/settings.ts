import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { metricstreamAccess, metricstreamResourceTypes } from "./access";

/**
 * Settings > Organization > Telemetry > Metric streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`metricstreamRoutes.routes.home`), so it has no `load` on the frontend.
 */
export const metricstreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "metric-streams",
    label: "Metric streams",
    description: "Metric streams you can change, with their ingest tokens and sources.",
    keywords: ["metrics", "ingest", "stream", "token"],
    gate: {
      accessRule: metricstreamAccess.manage,
      manageCapability: { objectType: metricstreamResourceTypes.stream },
    },
    aiTools: [
      "metricstream.listStreams",
      "metricstream.getStream",
      "metricstream.createStream",
      "metricstream.updateStream",
      "metricstream.deleteStream",
    ],
    order: 2,
  },
});
