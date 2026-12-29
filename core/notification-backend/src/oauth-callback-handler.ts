/**
 * OAuth Callback Handler
 *
 * Handles OAuth callback redirects from external providers.
 * Registered as HTTP handlers at `/api/notification/oauth/{strategyId}/callback`.
 */

import { type NotificationStrategyRegistry } from "@checkstack/notification-backend-api";
import { verifyOAuthState, type ConfigService } from "@checkstack/backend-api";
import type { SafeDatabase } from "@checkstack/backend-api";
import {
  extractErrorMessage,
  resolveRoute,
  type Logger,
} from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import { createStrategyService } from "./strategy-service";
import type * as schema from "./schema";

export interface OAuthCallbackDeps {
  db: SafeDatabase<typeof schema>;
  configService: ConfigService;
  strategyRegistry: NotificationStrategyRegistry;
  baseUrl: string;
  logger: Logger;
  /**
   * Resolve the id of the principal authenticated on the callback request (the
   * browser's session cookie rides along on the top-level redirect). When it
   * resolves to an id, it MUST equal the user the signed state was minted
   * for. Optional so existing test setups keep working; production wires it.
   */
  getRequestUserId?: (req: Request) => Promise<string | undefined>;
}

/** Longest wait for the provider to exchange a code. */
const TOKEN_EXCHANGE_TIMEOUT_MS = 15_000;

/** Default post-link landing page. */
export const NOTIFICATION_OAUTH_DEFAULT_RETURN_URL = resolveRoute(
  notificationRoutes.routes.settings,
);

/**
 * The signed-state `purpose` for a notification strategy's OAuth flow. Binds a
 * state to ONE strategy so it cannot be replayed against another.
 */
export function notificationOAuthStatePurpose(strategyId: string): string {
  return `notification-oauth:${strategyId}`;
}

/**
 * Create an OAuth callback handler that routes to the appropriate strategy.
 *
 * @param deps - Service dependencies
 * @returns HTTP handler function for OAuth callbacks
 */
export function createOAuthCallbackHandler(
  deps: OAuthCallbackDeps
): (req: Request) => Promise<Response> {
  const {
    db,
    configService,
    strategyRegistry,
    baseUrl,
    logger,
    getRequestUserId,
  } = deps;

  const strategyService = createStrategyService({
    db,
    configService,
    strategyRegistry,
  });

  return async (req: Request): Promise<Response> => {
    const url = new URL(req.url);

    // Extract strategy ID from path: /oauth/{strategyId}/callback
    const pathParts = url.pathname.split("/");
    const oauthIndex = pathParts.indexOf("oauth");
    if (oauthIndex === -1 || pathParts.length <= oauthIndex + 2) {
      return new Response("Invalid OAuth path", { status: 400 });
    }

    const strategyId = pathParts[oauthIndex + 1];
    const action = pathParts[oauthIndex + 2]; // "callback" or other actions

    if (action !== "callback") {
      return new Response(`Unknown OAuth action: ${action}`, { status: 400 });
    }

    // Find strategy
    const strategy = strategyRegistry.getStrategy({ qualifiedId: strategyId });
    if (!strategy) {
      return new Response(`Strategy not found: ${strategyId}`, { status: 404 });
    }

    if (!strategy.oauth) {
      return new Response(`Strategy ${strategyId} does not support OAuth`, {
        status: 400,
      });
    }

    const oauth = strategy.oauth;

    // Get code and state from query params
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const error = url.searchParams.get("error");

    // Handle error from provider
    if (error) {
      const errorDescription =
        url.searchParams.get("error_description") || error;
      return Response.redirect(
        `${baseUrl}${NOTIFICATION_OAUTH_DEFAULT_RETURN_URL}?error=${encodeURIComponent(
          errorDescription
        )}`,
        302
      );
    }

    if (!code || !state) {
      return Response.redirect(
        `${baseUrl}${NOTIFICATION_OAUTH_DEFAULT_RETURN_URL}?error=${encodeURIComponent(
          "Missing code or state parameter"
        )}`,
        302
      );
    }

    // Verify the signed state: authentic, unexpired, minted for THIS
    // strategy. The legacy unsigned base64 format is rejected (an in-flight
    // flow started before the upgrade simply has to be restarted once).
    const stateData = verifyOAuthState({
      state,
      purpose: notificationOAuthStatePurpose(strategyId),
      defaultReturnUrl: NOTIFICATION_OAUTH_DEFAULT_RETURN_URL,
    });
    if (!stateData) {
      return Response.redirect(
        `${baseUrl}${NOTIFICATION_OAUTH_DEFAULT_RETURN_URL}?error=${encodeURIComponent(
          "Invalid or expired state parameter. Please start linking again."
        )}`,
        302
      );
    }

    // `returnUrl` is already sanitized to a same-site relative path.
    const { userId, returnUrl: finalReturnUrl } = stateData;

    // When the request carries a session, it must be the user the flow was
    // started for: otherwise someone is completing a flow in a different
    // user's browser (account-linking CSRF).
    if (getRequestUserId) {
      let sessionUserId: string | undefined;
      try {
        sessionUserId = await getRequestUserId(req);
      } catch {
        sessionUserId = undefined;
      }
      if (sessionUserId !== undefined && sessionUserId !== userId) {
        logger.warn(
          `OAuth callback for ${strategyId} rejected: session user does not match the signed state`
        );
        return Response.redirect(
          `${baseUrl}${finalReturnUrl}?error=${encodeURIComponent(
            "This link was started by a different user. Please start linking again."
          )}`,
          302
        );
      }
    }

    try {
      // Get strategy config to pass to OAuth functions
      const strategyConfig = await strategyService.getStrategyConfig({ strategy });
      if (!strategyConfig) {
        return Response.redirect(
          `${baseUrl}${finalReturnUrl}?error=${encodeURIComponent(
            "Strategy not configured"
          )}`,
          302
        );
      }

      // Exchange code for tokens
      const callbackUrl = `${baseUrl}/api/notification/oauth/${strategyId}/callback`;

      // Ask the channel for its credentials and endpoints (may be async).
      const { clientId, clientSecret } = await oauth.client({ config: strategyConfig });
      const { tokenUrl } = await oauth.endpoints({ config: strategyConfig });

      // Exchange authorization code for tokens
      const tokenResponse = await fetch(tokenUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: callbackUrl,
          client_id: clientId,
          client_secret: clientSecret,
        }),
        signal: AbortSignal.timeout(TOKEN_EXCHANGE_TIMEOUT_MS),
      });

      if (!tokenResponse.ok) {
        const errorText = await tokenResponse.text();
        logger.error(`OAuth token exchange failed: ${errorText}`);
        return Response.redirect(
          `${baseUrl}${finalReturnUrl}?error=${encodeURIComponent(
            "Token exchange failed"
          )}`,
          302
        );
      }

      const tokens = (await tokenResponse.json()) as Record<string, unknown>;

      // The channel says who the response links; token fields default to
      // the standard response names.
      const account = oauth.parseTokenResponse({ response: tokens });
      const accessToken =
        account.accessToken ??
        (typeof tokens.access_token === "string" ? tokens.access_token : undefined);
      if (!accessToken) {
        throw new Error("The token response carries no access token");
      }
      const refreshToken =
        account.refreshToken ??
        (typeof tokens.refresh_token === "string" ? tokens.refresh_token : undefined);
      const expiresIn =
        account.expiresInSeconds ??
        (typeof tokens.expires_in === "number" ? tokens.expires_in : undefined);
      const externalId = account.externalId;
      // Without it nothing can ever be delivered, yet the channel would look
      // connected.
      if (externalId.trim() === "") {
        throw new Error("The token response does not say who signed in");
      }

      // Calculate expiration date
      const expiresAt = expiresIn
        ? new Date(Date.now() + expiresIn * 1000)
        : undefined;

      // Store tokens via StrategyService
      await strategyService.storeOAuthTokens({
        userId,
        strategyId,
        externalId,
        accessToken,
        refreshToken,
        expiresAt,
      });

      // Redirect to return URL with success
      return Response.redirect(
        `${baseUrl}${finalReturnUrl}?linked=${strategyId}`,
        302
      );
    } catch (error_) {
      logger.error(`OAuth callback error: ${extractErrorMessage(error_)}`);
      return Response.redirect(
        `${baseUrl}${finalReturnUrl}?error=${encodeURIComponent(
          "OAuth processing failed"
        )}`,
        302
      );
    }
  };
}
