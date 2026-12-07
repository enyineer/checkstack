import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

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
  iconName: "KeyRound",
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
      gate: { requiresAuth: true },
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
