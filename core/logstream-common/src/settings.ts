import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { logstreamContract } from "./rpc-contract";

/**
 * Settings > Organization > Telemetry > Log streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`logstreamRoutes.routes.home`); its body is the frontend's section `load`.
 */
export const logstreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "log-streams",
    label: "Log streams",
    description: "Log streams you can change, with their ingest tokens and sources.",
    keywords: ["logs", "ingest", "stream", "token"],
    // The section lists the streams: open to whoever may create or change one.
    gate: {
      any: [
        { procedure: logstreamContract.createStream },
        { procedure: logstreamContract.updateStream },
      ],
    },
    route: {
      key: "home",
      legacy: ["/logstream", "/signals/logs/streams"],
    },
    aiTools: [
      "logstream.listStreams",
      "logstream.getStream",
      "logstream.createStream",
      "logstream.updateStream",
      "logstream.deleteStream",
    ],
    order: 1,
  },
});
