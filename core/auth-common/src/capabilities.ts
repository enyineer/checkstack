import { defineCapabilities } from "@checkstack/common";
import { authAccess } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * Capabilities of the Auth plugin: what an admin grants. Everything here is
 * `admin` level: user lists, role definitions and team memberships are
 * organization-wide and exposing them or changing them is access control.
 *
 * Team-scoped users manage their OWN team through team membership and grants
 * (handler-enforced), not through these global capabilities.
 */
export const authCapabilities = defineCapabilities({
  plugin: pluginMetadata,
  capabilities: {
    viewUsers: {
      title: "View users",
      description: "See the list of users, their email addresses and roles.",
      level: "admin",
      rules: [authAccess.users.read],
    },
    manageUsers: {
      title: "Add and manage users",
      description:
        "Create users, give them roles, delete them and sign them out.",
      level: "admin",
      rules: [authAccess.users.manage],
      requires: ["viewUsers", "viewRoles"],
    },
    viewRoles: {
      title: "View roles",
      description: "See the roles and what each of them allows.",
      level: "admin",
      rules: [authAccess.roles.read],
    },
    manageRoles: {
      title: "Manage roles",
      description: "Create, change and delete roles and choose what they allow.",
      level: "admin",
      rules: [authAccess.roles.manage],
      requires: ["viewRoles"],
    },
    viewTeams: {
      title: "View teams",
      description:
        "See every team, its members and what each team can access.",
      level: "admin",
      rules: [authAccess.teams.read],
    },
    manageTeams: {
      title: "Manage teams",
      description:
        "Create and delete teams, choose their members and what each team can access.",
      level: "admin",
      rules: [authAccess.teams.manage],
      requires: ["viewTeams"],
    },
    manageSignIn: {
      title: "Manage sign-in settings",
      description:
        "Turn sign-in methods on and off, and decide who may create an account and which AI tools may connect. Only an administrator can change the settings of an external sign-in method.",
      level: "admin",
      rules: [authAccess.strategies, authAccess.registration],
    },
    manageApplications: {
      title: "Manage applications",
      description:
        "Create, change and delete accounts for scripts and other programs, and replace their secrets.",
      level: "admin",
      rules: [authAccess.applications],
      requires: ["viewRoles"],
    },
  },
});
