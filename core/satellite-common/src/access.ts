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
    read: defineAccessRule(pluginMetadata, {
      resource: "satellite", label: "Satellite",
      level: "read",
      description: "View satellite list and status",
    }),
    manage: defineAccessRule(pluginMetadata, {
      resource: "satellite", label: "Satellite",
      level: "manage",
      description:
        "Manage satellites - create, delete, and configure satellite nodes",
    }),
  },
};
