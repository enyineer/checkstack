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
      title: "Invite and manage users",
      description:
        "Create users, assign their roles, delete them and manage their sessions.",
      level: "admin",
      rules: [authAccess.users.manage],
      requires: ["viewUsers", "viewRoles"],
    },
    viewRoles: {
      title: "View roles",
      description: "See roles and the access each of them grants.",
      level: "admin",
      rules: [authAccess.roles.read],
    },
    manageRoles: {
      title: "Manage roles",
      description: "Create, edit and delete roles and choose what they grant.",
      level: "admin",
      rules: [authAccess.roles.manage],
      requires: ["viewRoles"],
    },
    viewTeams: {
      title: "View teams",
      description:
        "See every team, its members and which resources each team can access.",
      level: "admin",
      rules: [authAccess.teams.read],
    },
    manageTeams: {
      title: "Manage teams",
      description:
        "Create and delete teams, manage their members and grant teams access to resources.",
      level: "admin",
      rules: [authAccess.teams.manage],
      requires: ["viewTeams"],
    },
    manageSignIn: {
      title: "Manage sign-in settings",
      description:
        "Configure sign-in methods, who may register and the MCP server connection settings.",
      level: "admin",
      rules: [authAccess.strategies, authAccess.registration],
    },
    manageApplications: {
      title: "Manage applications and API keys",
      description:
        "Create, edit and delete external applications and rotate their secrets.",
      level: "admin",
      rules: [authAccess.applications],
      requires: ["viewRoles"],
    },
  },
});
