import { access, accessPair } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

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
    },
  ),

  /**
   * DEPRECATED legacy rule, no longer enforced by any procedure or gate. The
   * dependency map is covered by `dependency.read` ("View dependencies"). The
   * rule stays registered and is claimed by the same capability so existing
   * role rows that hold it stay valid until the role migration folds it into
   * `dependency.dependency.read`.
   */
  map: access("map", "read", "View the dependency map (legacy: same as viewing dependencies)", {
    isDefault: true,
    pluginId: pluginMetadata.pluginId,
  }),
};

/**
 * All access rules for registration with the plugin system.
 */
export const dependencyAccessRules = [
  dependencyAccess.dependency.read,
  dependencyAccess.dependency.manage,
  dependencyAccess.map,
];
