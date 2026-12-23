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
        "See which storage adapters hold files, how much each feature uses and whether every instance can reach them (never a credential).",
      level: "view",
      rules: [storageAccess.read],
    },
    manage: {
      title: "Manage storage",
      description:
        "Choose where files are stored, change adapter settings and credentials, test the connection, move files between adapters and clean up unused files.",
      level: "admin",
      rules: [storageAccess.manage],
      requires: ["view"],
    },
  },
});
