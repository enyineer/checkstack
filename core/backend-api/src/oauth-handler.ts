/**
 * OAuth Handler Factory
 *
 * Provides a generic, reusable OAuth 2.0 handler for plugins that need OAuth flows.
 * Used by notification strategies but can be reused by any plugin.
 *
 * @module @checkstack/backend-api/oauth-handler
 */

import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Signed OAuth state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * How long a signed OAuth `state` stays valid. Covers a user reading the
 * provider's consent screen; a stale state just means "start linking again".
 */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

/** Domain-separation label for the state-signing key. */
const OAUTH_STATE_KEY_LABEL = "checkstack.oauth-state.v1";

/**
 * Resolve the server secret OAuth state is signed with. Every pod shares the
 * same env, so a state minted on one pod verifies on any other. Prefers
 * `BETTER_AUTH_SECRET`, falling back to `ENCRYPTION_MASTER_KEY` (both are
 * required for a working deployment).
 */
export function resolveOAuthStateSecret(
  env: Record<string, string | undefined> = process.env,
): string {
  const secret = env.BETTER_AUTH_SECRET || env.ENCRYPTION_MASTER_KEY;
  if (!secret) {
    throw new Error(
      "OAuth state signing requires BETTER_AUTH_SECRET (or ENCRYPTION_MASTER_KEY) to be set",
    );
  }
  return secret;
}

const OAuthStatePayloadSchema = z.object({
  v: z.literal(1),
  /** User the flow was started for. */
  uid: z.string().min(1),
  /** Sanitized same-site return path. */
  ret: z.string(),
  /** What the state is for (e.g. the strategy id); must match on verify. */
  p: z.string(),
  /** Random nonce (makes every state unique). */
  n: z.string().min(16),
  /** Expiry, epoch milliseconds. */
  exp: z.number().int(),
});

function stateMac({ secret, body }: { secret: string; body: string }): Buffer {
  // Derive a purpose-bound subkey from the deployment secret with HKDF so the
  // raw secret is never used directly as the MAC key.
  const key = Buffer.from(
    hkdfSync("sha256", secret, Buffer.alloc(0), OAUTH_STATE_KEY_LABEL, 32),
  );
  return createHmac("sha256", key).update(body).digest();
}

/**
 * Mint a signed, expiring OAuth `state` that binds the flow to `userId` and
 * `purpose`. The return URL is sanitized before it is embedded.
 */
export function signOAuthState({
  userId,
  returnUrl,
  purpose,
  defaultReturnUrl,
  secret = resolveOAuthStateSecret(),
  now = Date.now(),
  ttlMs = OAUTH_STATE_TTL_MS,
}: {
  userId: string;
  returnUrl: string | undefined;
  purpose: string;
  defaultReturnUrl: string;
  secret?: string;
  now?: number;
  ttlMs?: number;
}): string {
  const payload: z.infer<typeof OAuthStatePayloadSchema> = {
    v: 1,
    uid: userId,
    ret: sanitizeOAuthReturnUrl({ returnUrl, fallback: defaultReturnUrl }),
    p: purpose,
    n: randomBytes(16).toString("base64url"),
    exp: now + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${body}.${stateMac({ secret, body }).toString("base64url")}`;
}

/**
 * Verify a signed OAuth `state`. Returns the bound user + sanitized return URL,
 * or `undefined` for anything forged, tampered, expired, malformed, or minted
 * for a different `purpose` (including the legacy unsigned base64 format).
 */
export function verifyOAuthState({
  state,
  purpose,
  defaultReturnUrl,
  secret = resolveOAuthStateSecret(),
  now = Date.now(),
}: {
  state: string;
  purpose: string;
  defaultReturnUrl: string;
  secret?: string;
  now?: number;
}): { userId: string; returnUrl: string } | undefined {
  const dot = state.indexOf(".");
  if (dot <= 0 || dot !== state.lastIndexOf(".")) return undefined;
  const body = state.slice(0, dot);
  const presented = Buffer.from(state.slice(dot + 1), "base64url");
  const expected = stateMac({ secret, body });
  if (
    presented.length !== expected.length ||
    !timingSafeEqual(presented, expected)
  ) {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = OAuthStatePayloadSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  if (parsed.data.p !== purpose || parsed.data.exp <= now) return undefined;
  return {
    userId: parsed.data.uid,
    returnUrl: sanitizeOAuthReturnUrl({
      returnUrl: parsed.data.ret,
      fallback: defaultReturnUrl,
    }),
  };
}

/** Throwaway origin used only to resolve a relative return path. */
const RETURN_URL_PROBE_ORIGIN = "http://return-url.invalid";

/**
 * Accept a post-OAuth return URL only when it is a same-site RELATIVE path:
 * starts with a single `/` (not `//`), contains no backslash or control
 * character, and resolves to the same origin (so `/@evil.com`-style or
 * scheme tricks cannot leave the site). Anything else yields `fallback`.
 * Returns the normalized `path?query#hash`.
 */
export function sanitizeOAuthReturnUrl({
  returnUrl,
  fallback,
}: {
  returnUrl: string | undefined | null;
  fallback: string;
}): string {
  if (typeof returnUrl !== "string" || returnUrl.length === 0) return fallback;
  if (!returnUrl.startsWith("/") || returnUrl.startsWith("//")) return fallback;
  if (returnUrl.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex -- rejecting control chars is the point
  if (/[\u0000-\u001F\u007F]/.test(returnUrl)) return fallback;
  let resolved: URL;
  try {
    resolved = new URL(returnUrl, RETURN_URL_PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (resolved.origin !== RETURN_URL_PROBE_ORIGIN) return fallback;
  if (resolved.username || resolved.password) return fallback;
  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// OAuth Configuration Interface
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * OAuth 2.0 provider configuration.
 * Designed for declarative definition with minimal boilerplate.
 */
export interface OAuthConfig {
  /**
   * OAuth 2.0 client ID.
   * Can be a function for lazy loading from ConfigService.
   */
  clientId: string | (() => string | Promise<string>);

  /**
   * OAuth 2.0 client secret.
   * Can be a function for lazy loading from ConfigService.
   */
  clientSecret: string | (() => string | Promise<string>);

  /**
   * Scopes to request from the OAuth provider.
   */
  scopes: string[];

  /**
   * Provider's authorization URL (where users are redirected to consent).
   * @example "https://slack.com/oauth/v2/authorize"
   */
  authorizationUrl: string;

  /**
   * Provider's token exchange URL.
   * @example "https://slack.com/api/oauth.v2.access"
   */
  tokenUrl: string;

  /**
   * Extract the user's external ID from the token response.
   * This ID is used to identify the user on the external platform.
   *
   * @example (response) => response.authed_user.id // Slack
   * @example (response) => response.user.id // Discord
   */
  extractExternalId: (tokenResponse: Record<string, unknown>) => string;

  /**
   * Optional: Custom state encoder for CSRF protection.
   * Default implementation is a signed, expiring state (see
   * {@link signOAuthState}) bound to the user and this integration.
   */
  encodeState?: (userId: string, returnUrl: string) => string;

  /**
   * Optional: Custom state decoder.
   * Must match the encoder implementation.
   */
  decodeState?: (state: string) => { userId: string; returnUrl: string };

  /**
   * Optional: Custom authorization URL builder.
   * Use when provider has non-standard OAuth parameters.
   */
  buildAuthUrl?: (params: {
    clientId: string;
    redirectUri: string;
    scopes: string[];
    state: string;
  }) => string;

  /**
   * Optional: Custom token refresh logic.
   * Only needed if the provider uses refresh tokens.
   */
  refreshToken?: (refreshToken: string) => Promise<{
    accessToken: string;
    refreshToken?: string;
    expiresIn?: number;
  }>;

  /**
   * Optional: Extract access token from response.
   * Default: response.access_token
   */
  extractAccessToken?: (response: Record<string, unknown>) => string;

  /**
   * Optional: Extract refresh token from response.
   * Default: response.refresh_token
   */
  extractRefreshToken?: (
    response: Record<string, unknown>
  ) => string | undefined;

  /**
   * Optional: Extract token expiration (seconds from now).
   * Default: response.expires_in
   */
  extractExpiresIn?: (response: Record<string, unknown>) => number | undefined;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Handler Configuration
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Token storage callback parameters.
 */
export interface OAuthTokenData {
  userId: string;
  externalId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
}

/**
 * Configuration for creating an OAuth handler.
 */
export interface OAuthHandlerConfig {
  /** OAuth provider configuration */
  oauth: OAuthConfig;

  /** Unique identifier for this OAuth integration */
  qualifiedId: string;

  /** Base URL for constructing callback URLs */
  baseUrl: string;

  /** Default return URL after OAuth flow completes */
  defaultReturnUrl: string;

  /** Called when tokens are received from provider */
  onTokenReceived: (data: OAuthTokenData) => Promise<void>;

  /** Called when user unlinks their account */
  onUnlink: (userId: string) => Promise<void>;

  /** Get current user ID from the request (requires auth) */
  getUserIdFromRequest: (req: Request) => Promise<string | undefined>;

  /** Optional: Error page URL for displaying errors */
  errorUrl?: string;
}

/**
 * Result of creating an OAuth handler.
 */
export interface OAuthHandlerResult {
  /** The HTTP request handler */
  handler: (req: Request) => Promise<Response>;

  /** Generated endpoint paths */
  paths: {
    /** Start OAuth flow */
    auth: string;
    /** Handle provider callback */
    callback: string;
    /** Refresh expired token */
    refresh: string;
    /** Unlink account */
    unlink: string;
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Default Implementations
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function createDefaultStateCodec({
  purpose,
  defaultReturnUrl,
}: {
  purpose: string;
  defaultReturnUrl: string;
}): {
  encode: (userId: string, returnUrl: string) => string;
  decode: (state: string) => { userId: string; returnUrl: string };
} {
  return {
    encode: (userId, returnUrl) =>
      signOAuthState({ userId, returnUrl, purpose, defaultReturnUrl }),
    decode: (state) => {
      const verified = verifyOAuthState({ state, purpose, defaultReturnUrl });
      if (!verified) throw new Error("Invalid OAuth state");
      return verified;
    },
  };
}

function defaultBuildAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: string[];
  state: string;
  authorizationUrl: string;
}): string {
  const url = new URL(params.authorizationUrl);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", params.scopes.join(" "));
  url.searchParams.set("state", params.state);
  url.searchParams.set("response_type", "code");
  return url.toString();
}

async function resolveValue(
  value: string | (() => string | Promise<string>)
): Promise<string> {
  return typeof value === "function" ? await value() : value;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// OAuth Handler Factory
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Creates a reusable OAuth 2.0 handler for a given configuration.
 *
 * @example
 * ```typescript
 * const { handler, paths } = createOAuthHandler({
 *   oauth: {
 *     clientId: () => config.slackClientId,
 *     clientSecret: () => config.slackClientSecret,
 *     scopes: ["users:read", "chat:write"],
 *     authorizationUrl: "https://slack.com/oauth/v2/authorize",
 *     tokenUrl: "https://slack.com/api/oauth.v2.access",
 *     extractExternalId: (res) => res.authed_user.id,
 *   },
 *   qualifiedId: "notification-slack.slack",
 *   baseUrl: "https://myapp.com",
 *   defaultReturnUrl: "/settings/notifications",
 *   onTokenReceived: (data) => storeToken(data),
 *   onUnlink: (userId) => clearToken(userId),
 *   getUserIdFromRequest: (req) => authService.getUserId(req),
 * });
 *
 * // Register: rpc.registerHttpHandler(handler, `/oauth/${qualifiedId}`);
 * ```
 */
export function createOAuthHandler(
  config: OAuthHandlerConfig
): OAuthHandlerResult {
  const { oauth, qualifiedId, baseUrl, defaultReturnUrl } = config;

  const defaultCodec = createDefaultStateCodec({
    purpose: `oauth-handler:${qualifiedId}`,
    defaultReturnUrl,
  });
  const encodeState = oauth.encodeState ?? defaultCodec.encode;
  const decodeState = oauth.decodeState ?? defaultCodec.decode;

  const basePath = `/oauth/${qualifiedId}`;
  const paths = {
    auth: `${basePath}/auth`,
    callback: `${basePath}/callback`,
    refresh: `${basePath}/refresh`,
    unlink: `${basePath}/unlink`,
  };

  const callbackUrl = `${baseUrl}/api/notification${paths.callback}`;

  async function handler(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const pathname = url.pathname;

    // ─────────────────────────────────────────────────────────────────────────
    // GET /auth - Start OAuth flow
    // ─────────────────────────────────────────────────────────────────────────
    if (pathname.endsWith("/auth") && req.method === "GET") {
      const userId = await config.getUserIdFromRequest(req);
      if (!userId) {
        return new Response("Unauthorized", { status: 401 });
      }

      const returnUrl = sanitizeOAuthReturnUrl({
        returnUrl: url.searchParams.get("returnUrl"),
        fallback: defaultReturnUrl,
      });
      const state = encodeState(userId, returnUrl);

      const clientId = await resolveValue(oauth.clientId);

      const authUrl = oauth.buildAuthUrl
        ? oauth.buildAuthUrl({
            clientId,
            redirectUri: callbackUrl,
            scopes: oauth.scopes,
            state,
          })
        : defaultBuildAuthUrl({
            clientId,
            redirectUri: callbackUrl,
            scopes: oauth.scopes,
            state,
            authorizationUrl: oauth.authorizationUrl,
          });

      return Response.redirect(authUrl, 302);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET /callback - Handle provider callback
    // ─────────────────────────────────────────────────────────────────────────
    if (pathname.endsWith("/callback") && req.method === "GET") {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error");

      if (error) {
        const errorUrl = config.errorUrl ?? defaultReturnUrl;
        return Response.redirect(
          `${errorUrl}?error=${encodeURIComponent(error)}`,
          302
        );
      }

      if (!code || !state) {
        return new Response("Missing code or state", { status: 400 });
      }

      let stateData: { userId: string; returnUrl: string };
      try {
        const decoded = decodeState(state);
        stateData = {
          userId: decoded.userId,
          // Re-sanitize: a custom decoder may hand back anything.
          returnUrl: sanitizeOAuthReturnUrl({
            returnUrl: decoded.returnUrl,
            fallback: defaultReturnUrl,
          }),
        };
      } catch {
        return new Response("Invalid state", { status: 400 });
      }

      // The callback is a top-level navigation, so the browser still carries
      // the session cookie. When a session is present it must belong to the
      // user the flow was started for; a mismatch means someone is trying to
      // attach their provider account to another user's session (or vice
      // versa).
      const sessionUserId = await config.getUserIdFromRequest(req);
      if (sessionUserId !== undefined && sessionUserId !== stateData.userId) {
        return new Response("OAuth state does not match the signed-in user", {
          status: 403,
        });
      }

      // Exchange code for tokens
      const clientId = await resolveValue(oauth.clientId);
      const clientSecret = await resolveValue(oauth.clientSecret);

      const tokenResponse = await fetch(oauth.tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: callbackUrl,
          grant_type: "authorization_code",
        }),
      });

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        console.error("OAuth token exchange failed:", errorText);
        return Response.redirect(
          `${stateData.returnUrl}?error=token_exchange_failed`,
          302
        );
      }

      const tokenData = (await tokenResponse.json()) as Record<string, unknown>;

      // Extract token data
      const extractAccessToken =
        oauth.extractAccessToken ??
        ((r: Record<string, unknown>) => r.access_token as string);
      const extractRefreshToken =
        oauth.extractRefreshToken ??
        ((r: Record<string, unknown>) => r.refresh_token as string | undefined);
      const extractExpiresIn =
        oauth.extractExpiresIn ??
        ((r: Record<string, unknown>) => r.expires_in as number | undefined);

      const accessToken = extractAccessToken(tokenData);
      const refreshToken = extractRefreshToken(tokenData);
      const expiresIn = extractExpiresIn(tokenData);
      const externalId = oauth.extractExternalId(tokenData);

      const expiresAt = expiresIn
        ? new Date(Date.now() + expiresIn * 1000)
        : undefined;

      // Store tokens
      await config.onTokenReceived({
        userId: stateData.userId,
        externalId,
        accessToken,
        refreshToken,
        expiresAt,
      });

      return Response.redirect(stateData.returnUrl, 302);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // POST /refresh - Refresh expired token
    // ─────────────────────────────────────────────────────────────────────────
    if (pathname.endsWith("/refresh") && req.method === "POST") {
      const userId = await config.getUserIdFromRequest(req);
      if (!userId) {
        return new Response("Unauthorized", { status: 401 });
      }

      if (!oauth.refreshToken) {
        return Response.json(
          { error: "Token refresh not supported" },
          { status: 501 }
        );
      }

      // Get refresh token from request body
      const body = (await req.json()) as { refreshToken?: string };
      if (!body.refreshToken) {
        return Response.json(
          { error: "Missing refreshToken" },
          { status: 400 }
        );
      }

      try {
        const result = await oauth.refreshToken(body.refreshToken);
        return Response.json(result);
      } catch (error) {
        return Response.json(
          { error: extractErrorMessage(error, "Refresh failed") },
          { status: 500 }
        );
      }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // DELETE /unlink - Disconnect account
    // ─────────────────────────────────────────────────────────────────────────
    if (pathname.endsWith("/unlink") && req.method === "DELETE") {
      const userId = await config.getUserIdFromRequest(req);
      if (!userId) {
        return new Response("Unauthorized", { status: 401 });
      }

      await config.onUnlink(userId);
      return new Response(undefined, { status: 204 });
    }

    return new Response("Not Found", { status: 404 });
  }

  return { handler, paths };
}
