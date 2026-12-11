import { z } from "zod";
import { defineForm, defineSettings, field, withConfigMeta } from "@checkstack/common";
import { authAccess } from "./access";

/**
 * Operator-facing help text for each MCP / OAuth Authorization Server setting.
 *
 * Single source of truth: the persisted settings schema
 * (`mcpOAuthSettings` below), the RPC contract it emits, and the admin UI all
 * read these strings, so the help text an admin sees can never drift from the
 * schema that is stored.
 */
export const MCP_OAUTH_SETTING_DESCRIPTIONS = {
  enabled:
    "When enabled, Checkstack acts as an OAuth Authorization Server and serves the MCP endpoint.",
  allowDynamicClientRegistration:
    "When enabled, MCP clients may self-register via Dynamic Client Registration.",
  dcrRateLimitMax: "Maximum DCR registrations per IP per window.",
  dcrRateLimitWindowSeconds:
    "Length of the fixed window the registrations per IP are counted in (stored in seconds).",
  writeTools:
    "Which tools that change data MCP clients may use. None: read-only. Non-destructive: creating and updating, but never deleting or revoking. All: everything the signed-in user and the token scope allow. The client's own tool approval is the consent for each change.",
  accessTokenTtlSeconds:
    "Lifetime of an OAuth access token (stored in seconds). Clients refresh it silently when it expires.",
  refreshTokenTtlSeconds:
    "Lifetime of an OAuth refresh token (stored in seconds). Sliding: every refresh issues a new token with a fresh lifetime.",
} as const;

/** What the MCP server lets clients do beyond reading. */
export const MCP_WRITE_TOOLS_POLICIES = [
  "none",
  "non-destructive",
  "all",
] as const;
export const mcpWriteToolsPolicySchema = z.enum(MCP_WRITE_TOOLS_POLICIES);
export type McpWriteToolsPolicy = z.infer<typeof mcpWriteToolsPolicySchema>;

/** Labels of the write-tools policies, read by the settings form and agents. */
export const MCP_WRITE_TOOLS_LABELS = {
  none: {
    label: "None (read-only)",
    description: "MCP clients can only read.",
  },
  "non-destructive": {
    label: "Non-destructive (create and update)",
    description: "Clients may create and update, but never delete or revoke.",
  },
  all: {
    label: "All (including delete and revoke)",
    description: "Everything the signed-in user and the token scope allow.",
  },
} as const satisfies Record<
  McpWriteToolsPolicy,
  { label: string; description: string }
>;

/**
 * The MCP toolsets a client picks with `?toolset=` on the endpoint URL. `full`
 * lists every tool; `compact` lists only the core tools plus a call gateway,
 * for clients that load every listed tool into the model's context up front.
 * Shared by the MCP server (ai-backend) and the connect-a-client UI.
 */
export const MCP_TOOLSETS = ["full", "compact"] as const;
export const mcpToolsetSchema = z.enum(MCP_TOOLSETS);
export type McpToolset = z.infer<typeof mcpToolsetSchema>;
/** Query parameter that selects the toolset on the MCP endpoint URL. */
export const MCP_TOOLSET_PARAM = "toolset";

/** Default when the admin never chose: everything the principal may do. */
export const DEFAULT_MCP_WRITE_TOOLS_POLICY: McpWriteToolsPolicy = "all";

/**
 * Bounds and defaults for the OAuth token lifetimes (seconds). Shared by the
 * persisted config schema, the RPC schema and the admin UI.
 */
export const OAUTH_TOKEN_TTL_BOUNDS = {
  accessToken: { min: 5 * 60, max: 24 * 60 * 60, default: 60 * 60 },
  refreshToken: {
    min: 60 * 60,
    max: 365 * 24 * 60 * 60,
    default: 30 * 24 * 60 * 60,
  },
} as const;

/**
 * Zod schema of the access token lifetime (bounded, whole seconds; the
 * `min` / `max` literals are {@link OAUTH_TOKEN_TTL_BOUNDS}`.accessToken`).
 */
export const accessTokenTtlSecondsSchema = field.duration({
  label: "Access token lifetime",
  description: MCP_OAUTH_SETTING_DESCRIPTIONS.accessTokenTtlSeconds,
  storedAs: "s",
  integer: true,
  presets: ["15m", "1h", "8h", "24h"],
  min: "5m",
  max: "24h",
  section: "tokens",
});

/**
 * Zod schema of the refresh token lifetime (bounded, whole seconds; the
 * `min` / `max` literals are {@link OAUTH_TOKEN_TTL_BOUNDS}`.refreshToken`).
 */
export const refreshTokenTtlSecondsSchema = field.duration({
  label: "Refresh token lifetime",
  description: MCP_OAUTH_SETTING_DESCRIPTIONS.refreshTokenTtlSeconds,
  storedAs: "s",
  integer: true,
  presets: ["1d", "7d", "30d", "90d"],
  min: "1h",
  max: "365d",
  section: "tokens",
});

/**
 * The AI platform OAuth AS + MCP server settings: the persisted shape AND the
 * wire shape of `getMcpOAuthSettings` / `setMcpOAuthSettings`. Every field has
 * a default, so a row stored before a field existed still parses and keeps the
 * previous behavior (token lifetimes were added later with Better Auth's own
 * defaults, 1h / 30d). The field hints and {@link mcpOAuthSettingsForm}'s
 * sections drive the Settings > Sign-in > MCP server form (`SettingsForm`).
 */
export const mcpOAuthSettingsSchema = z.object({
  enabled: field
    .boolean({
      label: "Enable MCP server",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.enabled,
      section: "server",
    })
    .default(false),
  /**
   * Cap on the tools that change data over MCP. Read by ai-backend's MCP
   * handler on every list/call (through `getMcpWriteToolsPolicy`), so a change
   * takes effect on every pod immediately.
   */
  writeTools: field
    .enum(MCP_WRITE_TOOLS_POLICIES, {
      label: "Write tools",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.writeTools,
      labels: MCP_WRITE_TOOLS_LABELS,
      section: "server",
    })
    .default(DEFAULT_MCP_WRITE_TOOLS_POLICY),
  allowDynamicClientRegistration: field
    .boolean({
      label: "Allow dynamic client registration",
      description: MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration,
      section: "registration",
    })
    .default(false),
  /**
   * Enforced by a shared-Postgres counter (never in-memory) so the cap holds
   * across all pods.
   */
  // `.positive()` (not `min: 1`) keeps the released contract input exactly as
  // it was; the hints are attached to that schema instead of a builder's.
  dcrRateLimitMax: withConfigMeta(
    z
      .number()
      .int()
      .positive()
      .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax)
      .meta({ title: "Registrations per IP" }),
    { "x-section": "registration" },
  ).default(5),
  dcrRateLimitWindowSeconds: withConfigMeta(
    z
      .number()
      .int()
      .positive()
      .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitWindowSeconds)
      .meta({ title: "Rate-limit window" }),
    {
      "x-section": "registration",
      "x-duration": { storedAs: "s", presets: ["1m", "15m", "1h", "1d"], min: "1s" },
    },
  ).default(3600),
  accessTokenTtlSeconds: accessTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  ),
  refreshTokenTtlSeconds: refreshTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
  ),
});

/** The MCP server settings form: sections over {@link mcpOAuthSettingsSchema}. */
export const mcpOAuthSettingsForm = defineForm(mcpOAuthSettingsSchema, {
  sections: [
    { id: "server", title: "Server" },
    {
      id: "registration",
      title: "Client registration",
      description:
        "While dynamic client registration is on, any client that can reach this instance can register itself (rate limited per IP). A registered client still needs a user to sign in and approve it, and keeps working after you turn registration off.",
    },
    {
      id: "tokens",
      title: "Token lifetimes",
      description:
        "New lifetimes apply to tokens issued after saving; tokens already issued keep their expiry. Revoke a client to end its access now.",
    },
  ],
});

export type McpOAuthSettings = z.infer<typeof mcpOAuthSettingsSchema>;

/** Defaults of {@link mcpOAuthSettingsSchema}: off until an operator opts in. */
export const DEFAULT_MCP_OAUTH_SETTINGS: McpOAuthSettings = {
  enabled: false,
  allowDynamicClientRegistration: false,
  dcrRateLimitMax: 5,
  dcrRateLimitWindowSeconds: 3600,
  writeTools: DEFAULT_MCP_WRITE_TOOLS_POLICY,
  accessTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  refreshTokenTtlSeconds: OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
};

/**
 * The MCP / OAuth Authorization Server settings. `id` is the PERSISTED config
 * id of the auth plugin's row; the platform serves the get / update
 * procedures and reloads authentication when a change is saved.
 */
export const mcpOAuthSettings = defineSettings({
  id: "ai.mcp-oauth",
  version: 1,
  schema: mcpOAuthSettingsSchema,
  default: DEFAULT_MCP_OAUTH_SETTINGS,
  access: authAccess.strategies,
  names: { get: "getMcpOAuthSettings", update: "setMcpOAuthSettings" },
  ai: {
    get: "Get the OAuth and MCP server settings: whether the MCP server is enabled, dynamic client registration and its rate limit, the write-tool cap and the token lifetimes.",
    update:
      "Change the OAuth and MCP server settings and reload authentication to apply them (for example enable the MCP server or cap the write tools). Only the fields you pass change.",
  },
});
