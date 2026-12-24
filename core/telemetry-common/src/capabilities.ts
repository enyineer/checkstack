import { defineCapabilities } from "@checkstack/common";

import { telemetryAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the telemetry plugin (the sources that feed log, metric and
 * trace streams). Stream-side capabilities live in each stream plugin.
 */
export const telemetryCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View telemetry sources",
      description:
        "See the sources that feed log, metric and trace streams and the source types available.",
      level: "view",
      rules: [telemetryAccess.read],
    },
    test: {
      title: "Test telemetry sources",
      description:
        "Check that a telemetry source, saved or still a draft, can reach its endpoint, without saving anything.",
      level: "operate",
      rules: [telemetryAccess.operate],
      requires: ["view"],
    },
    edit: {
      title: "Manage telemetry sources",
      description:
        "Create, change and delete telemetry sources and choose which streams they feed.",
      level: "edit",
      rules: [telemetryAccess.manage],
      requires: ["test"],
    },
    rotateCredentials: {
      title: "Rotate telemetry ingest credentials",
      description:
        "Issue a new ingest token or webhook secret for a source. Anyone holding the new credential can send data into the stream.",
      level: "admin",
      rules: [telemetryAccess.credential.manage],
      requires: ["view"],
    },
  },
});
