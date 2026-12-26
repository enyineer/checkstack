import { defineCapabilities } from "@checkstack/common";

import { tracestreamAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the tracestream plugin. A stream can be linked to catalog systems
 * (`setSystemLinks` takes `systemIds`); wave 4 lets a team that owns a linked
 * system see and work the stream.
 */
export const tracestreamCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View trace streams",
      description:
        "See trace streams, their traces, spans and service statistics.",
      level: "view",
      rules: [tracestreamAccess.read],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    edit: {
      title: "Manage trace streams",
      description:
        "Create, change and delete trace streams and their limits, and link streams to systems.",
      level: "edit",
      rules: [tracestreamAccess.manage],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
  },
});
