import { defineAccessRule } from "@checkstack/common";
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
    read: defineAccessRule(pluginMetadata, { resource: "users", label: "User", level: "read", description: "List all users" }),
    manage: defineAccessRule(pluginMetadata, { resource: "users", label: "User", level: "manage", description: "Create, delete and manage users: assign roles and manage their sessions" }),
  },

  /**
   * Role management access rules.
   */
  roles: {
    read: defineAccessRule(pluginMetadata, { resource: "roles", label: "Role", level: "read", description: "Read and list roles" }),
    manage: defineAccessRule(pluginMetadata, { resource: "roles", label: "Role", level: "manage", description: "Create, update and delete roles and their access rules" }),
  },

  /**
   * Authentication strategy management.
   */
  strategies: defineAccessRule(pluginMetadata, { resource: "strategies", label: "Sign-in method", level: "manage", description: "Manage authentication strategies and settings" }),

  /**
   * Registration settings management.
   */
  registration: defineAccessRule(pluginMetadata, { resource: "registration", label: "Registration setting", level: "manage", description: "Manage user registration settings" }),

  /**
   * External application management.
   */
  applications: defineAccessRule(pluginMetadata, { resource: "applications", label: "Application", level: "manage", description: "Create, update, delete, and view external applications" }),

  /**
   * Team management access rules.
   */
  teams: {
    read: defineAccessRule(pluginMetadata, {
      resource: "teams", label: "Team",
      level: "read",
      description: "View teams and team memberships",
    }),
    manage: defineAccessRule(pluginMetadata, {
      resource: "teams", label: "Team",
      level: "manage",
      description: "Create, delete, and manage all teams and resource access",
    }),
  },
};
