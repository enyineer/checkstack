import { z } from "zod";
import { Versioned } from "@checkstack/common";
import {
  DEFAULT_MCP_WRITE_TOOLS_POLICY,
  MCP_OAUTH_SETTING_DESCRIPTIONS,
  mcpWriteToolsPolicySchema,
  OAUTH_TOKEN_TTL_BOUNDS,
  accessTokenTtlSecondsSchema,
  refreshTokenTtlSecondsSchema,
} from "@checkstack/auth-common";

/**
 * Platform-level configuration for the AI platform OAuth Authorization Server
 * and MCP server (Phase 2). Controls Dynamic Client Registration (DCR) and the
 * per-IP DCR rate-limit. Token, consent, and client state are owned by Better
 * Auth's OAuth Provider tables; this is only the operator-facing toggle.
 */
export const mcpOAuthConfigV1 = z.object({
  /**
   * Whether the OAuth Authorization Server + MCP server are enabled at all.
   * Off by default so the AS surface only exists once an operator opts in.
   */
  enabled: z
    .boolean()
    .default(false)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.enabled),
  /**
   * Whether Dynamic Client Registration (`POST /oauth2/register`) is open. When
   * false, MCP clients must be registered out-of-band by an admin.
   */
  allowDynamicClientRegistration: z
    .boolean()
    .default(false)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.allowDynamicClientRegistration),
  /**
   * Max DCR registrations allowed per client IP within the fixed window.
   * Enforced by a shared-Postgres counter (never in-memory) so the cap holds
   * across all pods.
   */
  dcrRateLimitMax: z
    .number()
    .int()
    .positive()
    .default(5)
    .describe(MCP_OAUTH_SETTING_DESCRIPTIONS.dcrRateLimitMax),
  /** DCR rate-limit window length, in seconds. */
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
  /**
   * OAuth access / refresh token lifetimes. Added with defaults (1h / 30d,
   * Better Auth's own defaults), so configs stored before they existed parse
   * unchanged and keep the previous behavior.
   */
  accessTokenTtlSeconds: accessTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  ),
  refreshTokenTtlSeconds: refreshTokenTtlSecondsSchema.default(
    OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
  ),
});

export type McpOAuthConfig = z.infer<typeof mcpOAuthConfigV1>;

export const MCP_OAUTH_CONFIG_VERSION = 1;
export const MCP_OAUTH_CONFIG_ID = "ai.mcp-oauth";

export const mcpOAuthVersioned = new Versioned({
  version: MCP_OAUTH_CONFIG_VERSION,
  schema: mcpOAuthConfigV1,
});
