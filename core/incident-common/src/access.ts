import { access, accessPair, resourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type ids for the incident plugin's resources.
 * Reference these (never a raw `"incident.incident"` string) at capability call
 * sites so a typo fails typecheck.
 */
export const incidentResourceTypes = {
  incident: resourceType(pluginMetadata, "incident"),
};

/**
 * Access rules for the Incident plugin.
 */
export const incidentAccess = {
  /**
   * Incident access with read, operate and manage levels.
   * Read is public by default. Operate is "respond to incidents": declare,
   * post and edit your own updates, resolve, add links. Manage edits any
   * incident, deletes, and runs the bulk actions.
   * Uses system-level instance access for team-based filtering.
   *
   * Bulk endpoints should use the same access rule with instanceAccess
   * override at the contract level.
   */
  incident: accessPair(
    "incident",
    {
      read: {
        description: "View incidents",
        isDefault: true,
      },
      operate: {
        description:
          "Respond to incidents - declare, post updates, resolve, and add links",
      },
      manage: {
        description:
          "Manage incidents - edit any incident or update, delete, and use bulk actions",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "Incident",
    },
  ),
  /**
   * "See sensitive detail": the internal-audience updates, internal links and
   * the edit history of incident updates. A DIFFERENT noun than `incident`, so
   * holding `incident.incident.manage` does not imply it; the Manage incidents
   * capability requires the View internal incident updates capability instead.
   * Enforced in the read handlers (audience grading), not on a procedure.
   */
  internal: access(
    "incident-internal",
    "read",
    "View internal incident updates, internal links and edit history",
    { pluginId: pluginMetadata.pluginId },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const incidentAccessRules = [
  incidentAccess.incident.read,
  incidentAccess.incident.operate,
  incidentAccess.incident.manage,
  incidentAccess.internal,
];
