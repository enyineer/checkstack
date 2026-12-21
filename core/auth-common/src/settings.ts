import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { authAccess } from "./access";
import { authContract } from "./rpc-contract";

/**
 * Settings pages owned by the auth plugin. ONE definition each, shared by the
 * settings shell (nav, search, gates), the command palette and
 * `command.findSettings`. Page ids are the URL segments `/settings/<id>`.
 */

/** Settings > Personal > Profile (`/settings/profile`). */
export const profileSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "profile",
  group: "personal",
  label: "Profile",
  description:
    "Your name and email, your password, the sign-in methods connected to your account, where you are signed in, how to connect an AI agent and the teams you belong to.",
  icon: "UserRound",
  routes: { page: "profile", section: "profileSection", legacy: ["/auth/profile"] },
  keywords: ["account", "me", "user"],
  order: 0,
  sections: [
    {
      id: "account",
      label: "Account",
      description: "Your display name and email address.",
      gate: { signedIn: true },
      fields: [
        { id: "name", label: "Display name" },
        { id: "email", label: "Email" },
      ],
      aiTools: ["auth.getCurrentUserProfile", "auth.updateCurrentUser"],
    },
    {
      id: "password",
      label: "Password",
      description: "Change the password you sign in with.",
      keywords: ["change password", "credentials"],
      route: { key: "changePassword", legacy: ["/auth/change-password"] },
      gate: { signedIn: true },
      order: 1,
    },
    {
      id: "sign-in-methods",
      label: "Sign-in methods",
      description:
        "Connect an SSO, directory or social account to sign in with it. Checkstack never links them by email.",
      keywords: [
        "connect",
        "link account",
        "sso",
        "single sign-on",
        "directory",
        "social login",
        "identity provider",
      ],
      gate: { signedIn: true },
      order: 2,
      aiTools: ["auth.listMySignInMethods"],
    },
    {
      id: "sessions",
      label: "Sessions and connected apps",
      description:
        "Devices signed in to your account and apps (such as MCP clients) you authorized.",
      keywords: ["devices", "sign out", "revoke", "oauth"],
      gate: { signedIn: true },
      order: 3,
    },
    {
      id: "ai-agents",
      label: "Connect an AI agent",
      description:
        "Connect Claude, Cursor or another MCP client to Checkstack as you.",
      keywords: ["mcp", "claude", "cursor", "agent"],
      gate: { signedIn: true },
      order: 4,
      aiTools: ["auth.getMcpConnectionInfo"],
    },
    {
      id: "teams",
      label: "Your teams",
      description:
        "The teams you belong to and your role in each. Read-only: team managers change teams under Teams and access.",
      keywords: ["membership", "member", "team manager"],
      // Shown to anyone in a team, including plain members who cannot manage
      // it (they get no Teams and access page).
      gate: { inAnyTeam: true },
      order: 5,
      aiTools: ["auth.getMyTeams"],
    },
  ],
});

/**
 * Settings > Personal > API tokens (`/settings/api-tokens`). Every signed-in
 * user manages their own personal access tokens here.
 */
export const apiTokensSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "api-tokens",
  group: "personal",
  label: "API tokens",
  description:
    "Personal access tokens for scripts, CI and MCP clients. Each token acts as you, with your permissions.",
  icon: "KeyRound",
  routes: { page: "apiTokens" },
  keywords: [
    "personal access token",
    "pat",
    "api key",
    "bearer",
    "mcp",
    "cli",
    "revoke",
  ],
  order: 3,
  sections: [
    {
      id: "tokens",
      label: "Personal access tokens",
      description:
        "Create a token (shown once), see when each was last used, and revoke tokens you no longer need.",
      keywords: ["expiry", "expires", "last used"],
      gate: { signedIn: true },
      fields: [
        { id: "name", label: "Token name" },
        { id: "expires-in-days", label: "Expires in (days)" },
      ],
      aiTools: [
        "auth.listPersonalAccessTokens",
        "auth.revokePersonalAccessToken",
      ],
    },
  ],
});

/** Settings > Organization > Teams and access (`/settings/access`). */
export const accessSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "access",
  group: "organization",
  label: "Teams and access",
  description:
    "Teams and what they own, users and their roles, and applications (service accounts) that call the API.",
  icon: "Users",
  routes: { page: "settings", section: "accessSection" },
  // The full-page role editor, reached from the Roles section. `/role/new`
  // creates a custom role (`?from=<roleId>` duplicates one); `/role/:roleId`
  // edits a custom role. Each is gated by the procedure its save calls. (Not
  // `/roles/...`: sections and sub-routes share one URL namespace.)
  subRoutes: [
    {
      path: "/role/new",
      label: "New role",
      key: "roleCreate",
      gate: { procedure: authContract.createCustomRole },
    },
    {
      path: "/role/:roleId",
      label: "Edit role",
      key: "roleEdit",
      gate: { procedure: authContract.updateCustomRole },
    },
  ],
  keywords: ["permissions", "rbac", "members", "grants", "ownership"],
  order: 0,
  sections: [
    {
      id: "teams",
      label: "Teams",
      description:
        "Team members, managers, the resources each team owns and the team's notification channels. Team managers see their own teams.",
      keywords: [
        "members",
        "managers",
        "grants",
        "ownership",
        "team channels",
        "team alerts",
        "slack channel",
      ],
      route: { key: "teams", legacy: ["/auth/teams"] },
      // Change-level: a global team manager OR a manager of any team. A plain
      // member (or a global team reader) sees "Your teams" on Profile instead.
      gate: {
        any: [
          { procedure: authContract.createTeam },
          { managesAnyTeam: true },
        ],
      },
      aiTools: [
        "auth.getTeams",
        "auth.createTeam",
        "auth.updateTeam",
        "auth.addUserToTeam",
        "auth.removeUserFromTeam",
        "notification.listTeamChannels",
        "notification.proposeTeamChannel",
        "notification.setTeamFollow",
      ],
    },
    {
      id: "users",
      label: "Users",
      description:
        "Every account, its sign-in method, whether its email is verified, and its roles.",
      keywords: [
        "accounts",
        "invite",
        "create user",
        "email verified",
        "mark verified",
      ],
      gate: { procedure: authContract.updateUserRoles },
      order: 1,
      aiTools: [
        "auth.getUsers",
        "auth.updateUserRoles",
        "auth.deleteUser",
        "auth.markEmailVerified",
      ],
    },
    {
      id: "link-requests",
      label: "Link requests",
      description:
        "Sign-ins through an external identity provider whose email matches an existing user wait here for approval. Checkstack never links accounts by email on its own.",
      keywords: [
        "account linking",
        "link account",
        "approve",
        "sso",
        "directory",
        "social login",
        "audit",
      ],
      gate: { procedure: authContract.decideAccountLinkRequests },
      order: 2,
      aiTools: [
        "auth.listAccountLinkRequests",
        "auth.decideAccountLinkRequests",
        "auth.getIdentityAuditLog",
      ],
    },
    {
      id: "roles",
      label: "Roles",
      description:
        "Built-in presets (Viewer, Responder, Editor, Admin) and custom roles built from capabilities.",
      keywords: [
        "capabilities",
        "permissions",
        "rbac",
        "presets",
        "access rules",
      ],
      gate: { procedure: authContract.updateCustomRole },
      order: 3,
      aiTools: [
        "auth.getRoles",
        "auth.getCapabilities",
        "auth.previewRoleChange",
        "auth.createCustomRole",
        "auth.updateCustomRole",
        "auth.deleteRole",
      ],
    },
    {
      id: "guests",
      label: "Guest access",
      description:
        "What people can see without signing in: pick a goal such as the status overview and review the change before it applies.",
      keywords: [
        "anonymous",
        "public",
        "guest",
        "status overview",
        "not signed in",
        "preview as guest",
      ],
      gate: { procedure: authContract.updateCustomRole },
      order: 4,
      aiTools: [
        "auth.getCapabilities",
        "auth.getRoles",
        "auth.previewRoleChange",
        "auth.updateCustomRole",
      ],
    },
    {
      id: "applications",
      label: "Applications",
      description:
        "Service accounts with API keys for machine-to-machine access and automations.",
      keywords: ["service account", "api key", "machine", "run as"],
      gate: { procedure: authContract.updateApplication },
      order: 5,
      aiTools: [
        "auth.getApplications",
        "auth.createApplication",
        "auth.updateApplication",
        "auth.deleteApplication",
      ],
    },
    {
      id: "checker",
      label: "Access checker",
      description:
        "Why can or can't a user, application, team, role or guest do something? Shows what allows or blocks it and the cheapest fix.",
      keywords: [
        "explain",
        "why can't",
        "permission check",
        "debug access",
        "who can",
      ],
      // A diagnostic for people who can change roles, users or teams.
      gate: {
        any: [
          { procedure: authContract.createTeam },
          { anyRule: [authAccess.roles.manage, authAccess.users.manage] },
          { managesAnyTeam: true },
        ],
      },
      order: 6,
      aiTools: ["auth.explainAccess"],
    },
  ],
});

/** Settings > Organization > Sign-in (`/settings/sign-in`). */
export const signInSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "sign-in",
  group: "organization",
  label: "Sign-in",
  description:
    "How people sign in (password, single sign-on, directory or social accounts), whether they may register, and the MCP server for AI clients.",
  icon: "LogIn",
  routes: { page: "signIn", section: "signInSection" },
  // One setup page per sign-in method, reached from the Sign-in strategies
  // list (`/strategy/:strategyId`, not `/:strategyId`: sections and sub-routes
  // share one URL namespace). Gated by the procedure its save calls.
  subRoutes: [
    {
      path: "/strategy/:strategyId",
      label: "Sign-in method",
      key: "strategyEdit",
      gate: { procedure: authContract.updateStrategy },
    },
  ],
  keywords: ["authentication", "sso", "login", "identity provider"],
  order: 1,
  sections: [
    {
      id: "strategies",
      label: "Sign-in strategies",
      description: "Enable and configure each way to sign in.",
      keywords: ["credential", "password", "oauth", "oidc", "social login", "single sign-on", "directory"],
      gate: { procedure: authContract.updateStrategy },
      aiTools: ["auth.getStrategies", "auth.updateStrategy", "auth.testStrategy"],
    },
    {
      id: "registration",
      label: "Registration",
      description: "Whether new people may create an account themselves.",
      keywords: ["sign up", "self-service"],
      gate: { anyRule: [authAccess.registration] },
      fields: [{ id: "allow-registration", label: "Allow registration" }],
      order: 1,
      aiTools: ["auth.getRegistrationSettings", "auth.setRegistrationStatus"],
    },
    {
      id: "mcp",
      label: "MCP server",
      description:
        "Let AI tools such as Claude connect to Checkstack, and set what they may change.",
      keywords: ["oauth", "mcp", "dynamic client registration", "dcr", "ai"],
      gate: { procedure: authContract.setMcpOAuthSettings },
      fields: [
        { id: "allowDynamicClientRegistration", label: "Let AI tools register themselves" },
        { id: "writeTools", label: "Most an AI tool may change" },
      ],
      order: 2,
      aiTools: ["auth.getMcpOAuthSettings", "auth.setMcpOAuthSettings"],
    },
  ],
});
