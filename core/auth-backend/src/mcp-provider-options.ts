import { mcp, type McpOptions } from "@better-auth/mcp";
import { extractErrorMessage } from "@checkstack/common";
import {
  MCP_WRITE_LEVEL_ONLY_SCOPES,
  MCP_WRITE_TOOLS_LEVEL_SCOPES,
  OAUTH_TOKEN_TTL_BOUNDS,
} from "@checkstack/auth-common";
import { trimTrailingSlashes } from "@checkstack/common";

/**
 * Options for Better Auth's `mcp()` OAuth provider plugin, the Authorization
 * Server MCP clients authorize against. Pure so the MCP-client compatibility
 * policy is pinned by tests.
 */
export function buildMcpProviderOptions({
  baseUrl,
  allowDynamicClientRegistration,
  accessRuleIds,
  hashToken,
  assertAccountEnabled = async () => {},
  accessTokenTtlSeconds = OAUTH_TOKEN_TTL_BOUNDS.accessToken.default,
  refreshTokenTtlSeconds = OAUTH_TOKEN_TTL_BOUNDS.refreshToken.default,
}: {
  baseUrl: string;
  allowDynamicClientRegistration: boolean;
  accessRuleIds: string[];
  hashToken: (token: string) => string | Promise<string>;
  /** Throws for a disabled account: no token is issued or answered for it. */
  assertAccountEnabled?: (userId: string) => Promise<void>;
  /** Access token lifetime (seconds); admin-configurable, default 1h. */
  accessTokenTtlSeconds?: number;
  /** Sliding refresh token lifetime (seconds); default 30 days. */
  refreshTokenTtlSeconds?: number;
}): McpOptions {
  return {
    loginPage: "/auth/login",
    consentPage: "/auth/oauth-consent",
    resource: `${trimTrailingSlashes(baseUrl)}/api/ai/mcp`,
    disableJwtPlugin: true,
    allowDynamicClientRegistration,
    allowUnauthenticatedClientRegistration: allowDynamicClientRegistration,
    // MCP CLI clients (Claude Code, Cursor, the MCP SDK) register an RFC 8252
    // loopback redirect (`http://127.0.0.1:<port>/callback`) and omit
    // `application_type`. The OIDC default ("web") forbids loopback redirects,
    // which would make DCR fail for them. "infer" treats such a registration as
    // native (loopback / custom scheme) and keeps the web rules for the rest;
    // a client that SENDS `application_type` is never overridden.
    clientRegistrationDefaultApplicationType: "infer",
    storeTokens: { hash: hashToken },
    // Runs for the code and refresh grants before anything is rotated, so a
    // refresh token works again once the account is enabled.
    customTokenResponseFields: async ({ user }) => {
      if (user) await assertAccountEnabled(user.id);
      return {};
    },
    customUserInfoClaims: async ({ user }) => {
      await assertAccountEnabled(user.id);
      return {};
    },
    accessTokenExpiresIn: accessTokenTtlSeconds,
    // Sliding: each refresh-token rotation issues a new token valid for this
    // long, so an actively used client stays signed in indefinitely while an
    // idle one expires after this window.
    refreshTokenExpiresIn: refreshTokenTtlSeconds,
    // Every access rule stays a VALID scope (a client may request exactly
    // `incident.incident.read`), but discovery advertises only the identity
    // scopes and the two bundles. MCP clients request whatever the
    // protected-resource metadata advertises, so advertising ~100 rule ids
    // made every client ask for all of them on a ~100-badge consent screen.
    // The bare write levels are for apps that name their rules, so they are
    // valid but not advertised either.
    scopes: [
      ...ADVERTISED_SCOPES,
      ...Object.values(MCP_WRITE_LEVEL_ONLY_SCOPES),
      ...accessRuleIds,
    ],
    advertisedMetadata: { scopes_supported: [...ADVERTISED_SCOPES] },
  };
}

/**
 * Why AI tools cannot connect to an instance at this address, or `undefined`
 * when they can. The provider itself is asked, so the check and the build never
 * disagree: MCP requires https, except for this computer.
 */
export function mcpUnavailableReason({
  baseUrl,
}: {
  baseUrl: string;
}): string | undefined {
  try {
    mcp(
      buildMcpProviderOptions({
        baseUrl,
        allowDynamicClientRegistration: false,
        accessRuleIds: [],
        hashToken: (token) => token,
      }),
    );
    return undefined;
  } catch (error) {
    return extractErrorMessage(error);
  }
}

/** Scopes published in the OAuth / protected-resource discovery documents. */
const ADVERTISED_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "checkstack:read",
  // The per-connection write-level markers. A client requests all of them and
  // the consent screen grants the one the user chose (see
  // `MCP_WRITE_TOOLS_SCOPES`); `checkstack:write` doubles as the `all` marker.
  ...MCP_WRITE_TOOLS_LEVEL_SCOPES,
] as const;
