import { defineAccessRule } from "@checkstack/common";

import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the storage plugin.
 *
 * Storage is cluster-wide infrastructure (where every feature's files live),
 * not a per-team resource, so these are plain global rules with NO team
 * scoping: changing the adapter moves data for every feature, and a team grant
 * on "one storage" has no meaning. `read` shows the Storage settings page
 * (adapters, usage, status; never a credential); `manage` selects adapters,
 * saves their settings, runs a connection test, moves objects and cleans up.
 */
export const storageAccess = {
  /** See the configured adapters, usage per namespace and the move / cleanup state. */
  read: defineAccessRule({
    plugin: pluginMetadata,
    resource: "storage", label: "Storage setting", labelPlural: "Storage settings",
    level: "read",
    description: "See where files are stored, whether that works and how much each feature stores",
  }),

  /** Choose adapters, change their settings, test, move and clean up objects. */
  manage: defineAccessRule({
    plugin: pluginMetadata,
    resource: "storage", label: "Storage setting", labelPlural: "Storage settings",
    level: "manage",
    description: "Choose where files are stored, change the settings, move files and clean up",
  }),
};
