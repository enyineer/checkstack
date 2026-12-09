import { access, accessPair, type AccessRule } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Access rules for the Auth plugin.
 *
 * Rules are `<noun>.<level>` only: a verb never rides in the resource name
 * (the former `users.create`, `roles.create`, `roles.update` and `roles.delete`
 * rules are folded into `users.manage` / `roles.manage`). Admins grant them
 * through the capabilities in `capabilities.ts`.
 */
export const authAccess = {
  /**
   * User management access rules.
   */
  users: {
    read: access("users", "read", "List all users", {
      pluginId: pluginMetadata.pluginId,
    }),
    manage: access(
      "users",
      "manage",
      "Create, delete and manage users: assign roles and manage their sessions",
      { pluginId: pluginMetadata.pluginId },
    ),
  },

  /**
   * Role management access rules.
   */
  roles: {
    read: access("roles", "read", "Read and list roles", {
      pluginId: pluginMetadata.pluginId,
    }),
    manage: access(
      "roles",
      "manage",
      "Create, update and delete roles and their access rules",
      { pluginId: pluginMetadata.pluginId },
    ),
  },

  /**
   * Authentication strategy management.
   */
  strategies: access(
    "strategies",
    "manage",
    "Manage authentication strategies and settings",
    { pluginId: pluginMetadata.pluginId },
  ),

  /**
   * Registration settings management.
   */
  registration: access(
    "registration",
    "manage",
    "Manage user registration settings",
    { pluginId: pluginMetadata.pluginId },
  ),

  /**
   * External application management.
   */
  applications: access(
    "applications",
    "manage",
    "Create, update, delete, and view external applications",
    { pluginId: pluginMetadata.pluginId },
  ),

  /**
   * Team management access rules.
   */
  teams: accessPair(
    "teams",
    {
      read: { description: "View teams and team memberships" },
      manage: {
        description: "Create, delete, and manage all teams and resource access",
      },
    },
    { pluginId: pluginMetadata.pluginId },
  ),
};

/**
 * All access rules for registration with the plugin system.
 */
export const authAccessRules: AccessRule[] = [
  authAccess.users.read,
  authAccess.users.manage,
  authAccess.roles.read,
  authAccess.roles.manage,
  authAccess.strategies,
  authAccess.registration,
  authAccess.applications,
  authAccess.teams.read,
  authAccess.teams.manage,
];
