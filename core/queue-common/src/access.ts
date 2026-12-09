import { accessPair } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Queue plugin.
 */
export const queueAccess = {
  /**
   * Queue settings access.
   */
  settings: accessPair(
    "queue",
    {
      read: { description: "Read queue settings" },
      manage: { description: "Update queue settings" },
    },
    {
      pluginId: pluginMetadata.pluginId,
    },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const queueAccessRules = [
  queueAccess.settings.read,
  queueAccess.settings.manage,
];
