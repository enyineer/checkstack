import { defineAccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Satellite plugin.
 */
export const satelliteAccess = {
  /**
   * Satellite management access with read and manage levels.
   * Read allows viewing satellite list and status.
   * Manage allows creating, deleting, and managing satellites.
   */
  satellite: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "satellite", label: "Satellite", labelPlural: "Satellites",
      level: "read",
      description: "See satellites and whether they are online",
    }),
    manage: defineAccessRule({
      plugin: pluginMetadata,
      resource: "satellite", label: "Satellite", labelPlural: "Satellites",
      level: "manage",
      description:
        "Create, change and delete satellites, and replace their tokens",
    }),
  },
};
