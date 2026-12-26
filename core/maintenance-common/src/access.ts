import { defineAccessRule, defineResource } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { maintenanceMessages } from "./messages";

/**
 * Maintenances: a team-scopable resource with read, operate and manage levels.
 * Operate is "respond to maintenances": post updates, close, add links. Manage
 * schedules, reschedules and deletes. Bulk endpoints use the same rules with an
 * instanceAccess override at the contract level.
 */
export const maintenanceResource = defineResource({
  plugin: pluginMetadata,
  id: "maintenance",
    label: maintenanceMessages.maintenanceWindow,
    labelPlural: maintenanceMessages.maintenanceWindows,
    levels: {
      read: { description: "View planned maintenances" },
      operate: {
        description:
          "Respond to planned maintenances - post updates, close, and add links",
      },
      manage: {
        description:
          "Manage planned maintenances - schedule, reschedule, edit any update, delete, and use bulk actions",
      },
    },
  });

/**
 * "See sensitive detail": internal-audience updates, internal links and the
 * edit history of maintenance updates. A different noun than `maintenance`, so
 * `maintenance.maintenance.manage` does not imply it; the Manage maintenances
 * capability requires the View internal maintenance updates capability.
 * Enforced in the read handlers (audience grading), not on a procedure.
 */
export const maintenanceInternalRule = defineAccessRule({
  plugin: pluginMetadata,
  resource: "maintenance-internal", label: "Maintenance internals", labelPlural: "Maintenance internals",
  level: "read",
  description:
    "View internal maintenance updates, internal links and edit history",
});

/** Rules by name, for `proc({ access: [...] })`. */
export const maintenanceAccess = {
  maintenance: maintenanceResource.rules,
  internal: maintenanceInternalRule,
};

/** Resource types by name, for capability call sites (`useCanAccessType`, ...). */
export const maintenanceResourceTypes = {
  maintenance: maintenanceResource.type,
};
