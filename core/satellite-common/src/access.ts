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
      description: "View satellite list and status",
    }),
    manage: defineAccessRule({
      plugin: pluginMetadata,
      resource: "satellite", label: "Satellite", labelPlural: "Satellites",
      level: "manage",
      description:
        "Manage satellites - create, delete, and configure satellite nodes",
    }),
  },
};
