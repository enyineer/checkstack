import { defineCapabilities } from "@checkstack/common";
import { cacheAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the cache plugin. Cache entries can hold any plugin's data
 * and the settings choose the cache backend, so both are `admin`.
 */
export const cacheCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View cache status",
      description: "See cache statistics, the configured backend and cached entries.",
      level: "admin",
      group: "Platform",
      rules: [cacheAccess.settings.read],
    },
    manage: {
      title: "Manage cache settings",
      description: "Choose the cache backend and change its configuration.",
      level: "admin",
      group: "Platform",
      rules: [cacheAccess.settings.manage],
      requires: ["view"],
    },
  },
});
