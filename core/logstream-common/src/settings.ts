import { defineSettingsSection } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { logstreamAccess, logstreamResourceTypes } from "./access";

/**
 * Settings > Organization > Telemetry > Log streams, contributed to the
 * telemetry plugin's `telemetry` page by id. The section owns its route
 * (`logstreamRoutes.routes.home`), so it has no `load` on the frontend.
 */
export const logstreamSettingsSection = defineSettingsSection({
  pageId: "telemetry",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "log-streams",
    label: "Log streams",
    description: "Log streams you can change, with their ingest tokens and sources.",
    keywords: ["logs", "ingest", "stream", "token"],
    gate: {
      accessRule: logstreamAccess.manage,
      manageCapability: { objectType: logstreamResourceTypes.stream },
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
