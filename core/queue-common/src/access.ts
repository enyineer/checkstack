import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Queue plugin.
 */
export const queueAccess = {
  /**
   * Queue settings access.
   */
  settings: {
    read: defineAccessRule(pluginMetadata, {
      resource: "queue", label: "Queue setting", labelPlural: "Queue settings",
      level: "read",
      description: "Read queue settings",
    }),
    manage: defineAccessRule(pluginMetadata, {
      resource: "queue", label: "Queue setting", labelPlural: "Queue settings",
      level: "manage",
      description: "Update queue settings",
    }),
  },
};
