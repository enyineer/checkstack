import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { tracestreamAccess, tracestreamResourceTypes } from "./access";

/**
 * Settings > Organization > Telemetry > Trace streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`tracestreamRoutes.routes.home`), so it has no `load` on the frontend.
 */
export const tracestreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "trace-streams",
    label: "Trace streams",
    description: "Every trace stream you can see, with ingest tokens and sources.",
    keywords: ["traces", "ingest", "stream", "token"],
    gate: {
      accessRule: tracestreamAccess.read,
      manageCapability: { objectType: tracestreamResourceTypes.stream },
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
