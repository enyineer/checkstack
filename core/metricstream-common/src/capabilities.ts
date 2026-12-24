import { defineCapabilities } from "@checkstack/common";

import { metricstreamAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the metricstream plugin. A stream can be linked to catalog systems
 * (`setSystemLinks` takes `systemIds`); wave 4 lets a team that owns a linked
 * system see and work the stream.
 */
export const metricstreamCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View metric streams",
      description:
        "See metric streams, their metrics, series and charts.",
      level: "view",
      rules: [metricstreamAccess.read],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    edit: {
      title: "Manage metric streams",
      description:
        "Create, change and delete metric streams and their limits, and link streams to systems.",
      level: "edit",
      rules: [metricstreamAccess.manage],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
  },
});
