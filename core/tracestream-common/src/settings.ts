import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { tracestreamContract } from "./rpc-contract";

/**
 * Settings > Organization > Telemetry > Trace streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`tracestreamRoutes.routes.home`); its body is the frontend's section `load`.
 */
export const tracestreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "trace-streams",
    label: "Trace streams",
    description: "Trace streams you can change, with their ingest tokens and sources.",
    keywords: ["traces", "ingest", "stream", "token"],
    // The section lists the streams: open to whoever may create or change one.
    gate: {
      any: [
        { procedure: tracestreamContract.createStream },
        { procedure: tracestreamContract.updateStream },
      ],
    },
    route: {
      key: "home",
      legacy: ["/tracestream", "/signals/traces/streams"],
    },
    aiTools: [
      "tracestream.listStreams",
      "tracestream.getStream",
      "tracestream.createStream",
      "tracestream.updateStream",
      "tracestream.deleteStream",
    ],
    order: 3,
  },
});
