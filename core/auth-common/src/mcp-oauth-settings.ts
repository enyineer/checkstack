import { z } from "zod";

/**
 * Operator-facing help text for each MCP / OAuth Authorization Server setting.
 *
 * Single source of truth: the backend's persisted config schema
 * (`mcpOAuthConfigV1` in auth-backend), the RPC contract schema below, and the
 * admin UI all read these strings, so the help text an admin sees can never
 * drift from the schema that is stored.
 */
export const MCP_OAUTH_SETTING_DESCRIPTIONS = {
  enabled:
    "When enabled, Checkstack acts as an OAuth Authorization Server and serves the MCP endpoint.",
  allowDynamicClientRegistration:
    "When enabled, MCP clients may self-register via Dynamic Client Registration.",
  dcrRateLimitMax: "Maximum DCR registrations per IP per window.",
  dcrRateLimitWindowSeconds:
    "DCR rate-limit fixed-window length in seconds.",
} as const;

/**
 * The AI platform OAuth AS + MCP server settings as exchanged over RPC
 * (`getMcpOAuthSettings` / `setMcpOAuthSettings`). All fields are required on
 * the wire; defaults live in the backend's persisted config schema.
 */
export const mcpOAuthSettingsSchema = z.object({
  enabled: z.boolean().describe(MCP_OAUTH_SETTING_DESCRIPTIONS.enabled),
  allowDynamicClientRegistration: z
    .boolean()
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration),
  dcrRateLimitMax: z
    .number()
    .int()
    .positive()
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax),
  dcrRateLimitWindowSeconds: z
    .number()
    .int()
    .positive()
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitWindowSeconds),
});

export type McpOAuthSettings = z.infer<typeof mcpOAuthSettingsSchema>;
