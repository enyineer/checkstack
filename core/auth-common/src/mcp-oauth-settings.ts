import { z } from "zod";
import { defineSettings } from "@checkstack/common";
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
    "DCR rate-limit fixed-window length in seconds.",
  writeTools:
    "Which tools that change data MCP clients may use. None: read-only. Non-destructive: creating and updating, but never deleting or revoking. All: everything the signed-in user and the token scope allow. The client's own tool approval is the consent for each change.",
  accessTokenTtlSeconds:
    "Lifetime of an OAuth access token in seconds. Clients refresh it silently when it expires.",
  refreshTokenTtlSeconds:
    "Lifetime of an OAuth refresh token in seconds. Sliding: every refresh issues a new token with a fresh lifetime.",
} as const;

/** What the MCP server lets clients do beyond reading. */
export const MCP_WRITE_TOOLS_POLICIES = [
  "none",
  "non-destructive",
  "all",
] as const;
export const mcpWriteToolsPolicySchema = z.enum(MCP_WRITE_TOOLS_POLICIES);
export type McpWriteToolsPolicy = z.infer<typeof mcpWriteToolsPolicySchema>;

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

/** Zod schema of the access token lifetime (bounded, whole seconds). */
export const accessTokenTtlSecondsSchema = z
  .number()
  .int()
  .min(OAUTH_TOKEN_TTL_BOUNDS.accessToken.min)
  .max(OAUTH_TOKEN_TTL_BOUNDS.accessToken.max)
  .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.accessTokenTtlSeconds);

/** Zod schema of the refresh token lifetime (bounded, whole seconds). */
export const refreshTokenTtlSecondsSchema = z
  .number()
  .int()
  .min(OAUTH_TOKEN_TTL_BOUNDS.refreshToken.min)
  .max(OAUTH_TOKEN_TTL_BOUNDS.refreshToken.max)
  .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.refreshTokenTtlSeconds);

/**
 * The AI platform OAuth AS + MCP server settings: the persisted shape AND the
 * wire shape of `getMcpOAuthSettings` / `setMcpOAuthSettings`. Every field has
 * a default, so a row stored before a field existed still parses and keeps the
 * previous behavior (token lifetimes were added later with Better Auth's own
 * defaults, 1h / 30d).
 */
export const mcpOAuthSettingsSchema = z.object({
  enabled: z
    .boolean()
    .default(false)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.enabled),
  allowDynamicClientRegistration: z
    .boolean()
    .default(false)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration),
  /**
   * Enforced by a shared-Postgres counter (never in-memory) so the cap holds
   * across all pods.
   */
  dcrRateLimitMax: z
    .number()
    .int()
    .positive()
    .default(5)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax),
  dcrRateLimitWindowSeconds: z
    .number()
    .int()
    .positive()
    .default(3600)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitWindowSeconds),
  /**
   * Cap on the tools that change data over MCP. Read by ai-backend's MCP
   * handler on every list/call (through `getMcpWriteToolsPolicy`), so a change
   * takes effect on every pod immediately.
   */
  writeTools: mcpWriteToolsPolicySchema
    .default(DEFAULT_MCP_WRITE_TOOLS_POLICY)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.writeTools),
  accessTokenTtlSeconds: accessTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  ),
  refreshTokenTtlSeconds: refreshTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
  ),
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
