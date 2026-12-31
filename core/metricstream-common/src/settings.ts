import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { metricstreamContract } from "./rpc-contract";

/**
 * Settings > Organization > Telemetry > Metric streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`metricstreamRoutes.routes.home`); its body is the frontend's section `load`.
 */
export const metricstreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "metric-streams",
    label: "Metric streams",
    description: "Metric streams you can change, with their ingest tokens and sources.",
    keywords: ["metrics", "ingest", "stream", "token"],
    // The section lists the streams: open to whoever may create or change one.
    gate: {
      any: [
        { procedure: metricstreamContract.createStream },
        { procedure: metricstreamContract.updateStream },
      ],
    },
    route: {
      key: "home",
      legacy: ["/metricstream", "/signals/metrics/streams"],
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
