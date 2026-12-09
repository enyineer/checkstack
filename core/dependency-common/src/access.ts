import { accessPair, resourceType } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Plugin-qualified resource type of a dependency edge. MUST equal the noun the
 * access pair below uses ("dependency"), because team grants and the team
 * inheritance edge are keyed on `qualifyResourceType(pluginId, rule.resource)`.
 *
 * An edge has no owning team of its own: it inherits through BOTH of its
 * systems (`catalog.system`), so changing it needs a role on the source AND the
 * target (see `docs/.../backend/teams.md`).
 */
export const dependencyResourceTypes = {
  dependency: resourceType(pluginMetadata, "dependency"),
};

/**
 * Access rules for the Dependency plugin.
 */
export const dependencyAccess = {
  /**
   * Dependency access with both read and manage levels.
   *
   * Read is what "View dependencies" grants: dependency warnings and a system's
   * dependency list AND the full dependency map (the map is another view of the
   * same data, so it is no longer gated separately). It can be held by the
   * Anonymous role: every read only returns edges whose systems the caller may
   * read, so team-private systems never reach a guest.
   */
  dependency: accessPair(
    "dependency",
    {
      read: {
        description: "View dependency warnings on systems and the dashboard",
        isDefault: true,
      },
      manage: {
        description:
          "Manage system dependencies - create, edit, and delete dependency relationships",
      },
    },
    {
      pluginId: pluginMetadata.pluginId,
      label: "Dependency",
      labelPlural: "Dependencies",
    },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const dependencyAccessRules = [
  dependencyAccess.dependency.read,
  dependencyAccess.dependency.manage,
];
