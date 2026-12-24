import { defineCapabilities } from "@checkstack/common";

import { storageAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the storage plugin. Changing the adapter relocates the files
 * of every feature (script packages, speech models, ...), so management is
 * admin level.
 */
export const storageCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View storage",
      description:
        "See where files are stored, how much each feature stores and whether every server can reach the files. Passwords and keys are never shown.",
      level: "view",
      rules: [storageAccess.read],
    },
    manage: {
      title: "Manage storage",
      description:
        "Choose where files are stored, change the settings and keys, test the connection, move files and clean up unused files.",
      level: "admin",
      rules: [storageAccess.manage],
      requires: ["view"],
    },
  },
});
