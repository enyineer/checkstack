import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable labels of the catalog plugin's definitions (route placements).
 * Keys are `catalog.<name>`.
 */
export const catalogMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    systems: "Systems",
    configureSystems: "Configure systems",
    groups: "Groups",
    environments: "Environments",
    system: "System",
    newSystem: "New system",
    environment: "Environment",
    newEnvironment: "New environment",
  },
});
