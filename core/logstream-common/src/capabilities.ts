import { defineCapabilities } from "@checkstack/common";

import { logstreamAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the logstream plugin. A stream can be linked to catalog systems
 * (`setSystemLinks` takes `systemIds`); wave 4 lets a team that owns a linked
 * system see and work the stream.
 */
export const logstreamCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View log streams",
      description:
        "See log streams, their log lines, patterns and volume.",
      level: "view",
      rules: [logstreamAccess.read],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    operate: {
      title: "Mute log patterns",
      description:
        "Mute or unmute a log pattern so its lines stop counting toward alerts and error metrics.",
      level: "operate",
      rules: [logstreamAccess.operate],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    edit: {
      title: "Manage log streams",
      description:
        "Create, change and delete log streams, define and hide log patterns, and link streams to systems.",
      level: "edit",
      rules: [logstreamAccess.manage],
      requires: ["operate"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
  },
});
