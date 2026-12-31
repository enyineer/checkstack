import { defineCapabilities } from "@checkstack/common";
import { maintenanceAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import { catalogCapabilities } from "@checkstack/catalog-common";

/**
 * Maintenance capabilities: what an admin grants.
 *
 * - `view` (view): see planned maintenances; public-safe for status views.
 * - `viewInternal` (operate): internal updates, internal links and edit history,
 *   an explicit grant instead of a side effect of "manage".
 * - `respond` (operate): act on an existing maintenance (post and edit your own
 *   updates, close it, add links).
 * - `manage` (edit): SCHEDULE, reschedule and delete maintenances and edit any
 *   update. Scheduling is planning work: a window silences health notifications
 *   and notifies followers, so it is an `edit` capability (Editor preset), not
 *   something every on-call Responder gets by default.
 */
export const maintenanceCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    view: {
      title: "View maintenances",
      description: "See planned maintenances, their public updates and their links.",
      level: "view",
      rules: [maintenanceAccess.maintenance.read],
      requires: [catalogCapabilities.viewSystems.ref],
      publicSafe: true,
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    viewInternal: {
      title: "View internal maintenance updates",
      description:
        "See internal-only updates, internal links and the edit history of maintenance updates.",
      level: "operate",
      rules: [maintenanceAccess.internal],
      requires: ["view"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    respond: {
      title: "Respond to maintenances",
      description:
        "Post and edit your own updates on a maintenance, close it and add links.",
      level: "operate",
      rules: [maintenanceAccess.maintenance.operate],
      requires: ["view", "viewInternal"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
    manage: {
      title: "Manage maintenances",
      description:
        "Schedule and reschedule maintenances, edit any update, delete maintenances and use the bulk actions.",
      level: "edit",
      rules: [maintenanceAccess.maintenance.manage],
      requires: ["respond"],
      scopedBy: { type: "catalog.system", via: "systemIds" },
    },
  },
});
