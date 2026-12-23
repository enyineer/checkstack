import { defineMessages } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Translatable labels of the maintenance plugin's definitions (routes and
 * access resource). Keys are `maintenance.<name>`.
 */
export const maintenanceMessages = defineMessages({
  plugin: pluginMetadata,
  messages: {
    maintenance: "Maintenance",
    maintenanceWindow: "Maintenance window",
    maintenanceWindows: "Maintenance windows",
  },
});
