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
    read: defineAccessRule({ plugin: pluginMetadata, resource: "users", label: "User", labelPlural: "Users", level: "read", description: "List all users" }),
    manage: defineAccessRule({ plugin: pluginMetadata, resource: "users", label: "User", labelPlural: "Users", level: "manage", description: "Create, delete and manage users: assign roles and manage their sessions" }),
  },

  /**
   * Role management access rules.
   */
  roles: {
    read: defineAccessRule({ plugin: pluginMetadata, resource: "roles", label: "Role", labelPlural: "Roles", level: "read", description: "Read and list roles" }),
    manage: defineAccessRule({ plugin: pluginMetadata, resource: "roles", label: "Role", labelPlural: "Roles", level: "manage", description: "Create, change and delete roles and choose what they allow" }),
  },

  /**
   * Authentication strategy management.
   */
  strategies: defineAccessRule({ plugin: pluginMetadata, resource: "strategies", label: "Sign-in method", labelPlural: "Sign-in methods", level: "manage", description: "Manage sign-in methods and AI tool settings" }),

  /**
   * Registration settings management.
   */
  registration: defineAccessRule({ plugin: pluginMetadata, resource: "registration", label: "Registration setting", labelPlural: "Registration settings", level: "manage", description: "Manage user registration settings" }),

  /**
   * External application management.
   */
  applications: defineAccessRule({ plugin: pluginMetadata, resource: "applications", label: "Application", labelPlural: "Applications", level: "manage", description: "Create, update, delete, and view external applications" }),

  /**
   * Team management access rules.
   */
  teams: {
    read: defineAccessRule({
      plugin: pluginMetadata,
      resource: "teams", label: "Team", labelPlural: "Teams",
      level: "read",
      description: "View teams and team memberships",
    }),
    manage: defineAccessRule({
      plugin: pluginMetadata,
      resource: "teams", label: "Team", labelPlural: "Teams",
      level: "manage",
      description: "Create, change and delete all teams and choose what each team can access",
    }),
  },
};
