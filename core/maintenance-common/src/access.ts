import { access, accessPair, resourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the maintenance plugin's resources.
 * Reference these (never a raw `"maintenance.maintenance"` string) at capability
 * call sites so a typo fails typecheck.
 */
export const maintenanceResourceTypes = {
  maintenance: resourceType(pluginMetadata, "maintenance"),
};

/**
 * Access rules for the Maintenance plugin.
 */
export const maintenanceAccess = {
  /**
   * Maintenance access with read, operate and manage levels.
   * Read is public by default. Operate is "respond to maintenances": post
   * updates, close, add links. Manage schedules, reschedules and deletes.
   * Uses system-level instance access for team-based filtering.
   *
   * Bulk endpoints should use the same access rule with instanceAccess
   * override at the contract level.
   */
  maintenance: accessPair(
    "maintenance",
    {
      read: {
        description: "View planned maintenances",
        isDefault: true,
      },
      operate: {
        description:
          "Respond to planned maintenances - post updates, close, and add links",
      },
      manage: {
        description:
          "Manage planned maintenances - schedule, reschedule, edit any update, delete, and use bulk actions",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "Maintenance",
    },
  ),
  /**
   * "See sensitive detail": internal-audience updates, internal links and the
   * edit history of maintenance updates. A different noun than `maintenance`, so
   * `maintenance.maintenance.manage` does not imply it; the Manage maintenances
   * capability requires the View internal maintenance updates capability.
   * Enforced in the read handlers (audience grading), not on a procedure.
   */
  internal: access(
    "maintenance-internal",
    "read",
    "View internal maintenance updates, internal links and edit history",
    { pluginId: pluginMetadata.pluginId },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const maintenanceAccessRules = [
  maintenanceAccess.maintenance.read,
  maintenanceAccess.maintenance.operate,
  maintenanceAccess.maintenance.manage,
  maintenanceAccess.internal,
];
