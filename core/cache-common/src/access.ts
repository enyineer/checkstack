import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Cache plugin.
 */
export const cacheAccess = {
  /**
   * Cache settings access.
   */
  settings: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "cache", label: "Cache setting", labelPlural: "Cache settings",
      level: "read",
      description: "Read cache settings",
    }),
    manage: defineAccessRule({
      plugin: pluginMetadata,
      resource: "cache", label: "Cache setting", labelPlural: "Cache settings",
      level: "manage",
      description: "Update cache settings",
    }),
  },
};
