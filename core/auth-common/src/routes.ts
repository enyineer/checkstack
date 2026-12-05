import { createRoutes, resolveRoute } from "@checkstack/common";

/**
 * Route definitions for the auth plugin.
 */
export const authRoutes = createRoutes("auth", {
  login: "/login",
  register: "/register",
  error: "/error",
  settings: "/settings",
  teams: "/teams",
  forgotPassword: "/forgot-password",
  resetPassword: "/reset-password",
  changePassword: "/change-password",
  profile: "/profile",
  onboarding: "/onboarding",
  /**
   * OAuth 2.1 consent screen for the AI platform's Authorization Server.
   * Better Auth's OAuth Provider redirects the interactive authorization-code
   * flow here (`consentPage: "/auth/oauth-consent"`) with `consent_code`,
   * `client_id`, and `scope` query params; the page POSTs the decision to
   * `/api/auth/oauth2/consent` and follows the returned `redirectURI`.
   */
  oauthConsent: "/oauth-consent",
});

/**
 * Query parameter of the sign-in page naming the same-origin path to open after
 * signing in, e.g. `/auth/login?returnTo=/dashboards/abc`.
 */
export const AUTH_RETURN_TO_PARAM = "returnTo";

/** The sign-in page path that returns to `returnPath` after signing in. */
export function signInPathReturningTo({
  returnPath,
}: {
  returnPath: string;
}): string {
  return `${resolveRoute(authRoutes.routes.login)}?${new URLSearchParams({
    [AUTH_RETURN_TO_PARAM]: returnPath,
  })}`;
}
