import { defineCapabilities } from "@checkstack/common";
import { queueAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the queue plugin. Queue statistics and the job list can carry
 * job payloads and the settings choose the queue backend, so both are `admin`.
 */
export const queueCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View queue status",
      description: "See how many jobs wait, and the recent jobs with the names of what they work on, such as checks and systems.",
      level: "admin",
      group: "Platform",
      rules: [queueAccess.settings.read],
    },
    manage: {
      title: "Manage queue settings",
      description: "Choose where jobs wait, change its settings and when to warn.",
      level: "admin",
      group: "Platform",
      rules: [queueAccess.settings.manage],
      requires: ["view"],
    },
  },
});
