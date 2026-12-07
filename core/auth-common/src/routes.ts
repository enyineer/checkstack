import {
  createRoutes,
  IaNodes,
  mergeRoutes,
  resolveRoute,
} from "@checkstack/common";

const AUTH_FLOW = {
  exempt: "auth-flow",
  reason: "Sign-in flow; reached before the app shell",
} as const;

/**
 * Route definitions for the auth plugin. Sign-in flows stay under `/auth`
 * (emailed links and the OAuth consent page must never move); profile and
 * access management are Settings pages.
 */
export const authRoutes = mergeRoutes(
  createRoutes("auth", {
    login: { path: "/login", ia: AUTH_FLOW },
    register: { path: "/register", ia: AUTH_FLOW },
    error: { path: "/error", ia: AUTH_FLOW },
    forgotPassword: { path: "/forgot-password", ia: AUTH_FLOW },
    resetPassword: { path: "/reset-password", ia: AUTH_FLOW },
    onboarding: { path: "/onboarding", ia: AUTH_FLOW },
    /**
     * OAuth 2.1 consent screen for the AI platform's Authorization Server.
     * Better Auth's OAuth Provider redirects the interactive authorization-code
     * flow here (`consentPage: "/auth/oauth-consent"`) with `consent_code`,
     * `client_id`, and `scope` query params; the page POSTs the decision to
     * `/api/auth/oauth2/consent` and follows the returned `redirectURI`.
     */
    oauthConsent: { path: "/oauth-consent", ia: AUTH_FLOW },
  }),
  createRoutes(
    "auth",
    {
      settings: {
        path: "/access",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Users and access",
          order: 0,
          keywords: ["users", "roles", "permissions", "sign-in", "SSO"],
          sections: [
            { id: "users", label: "Users" },
            { id: "roles", label: "Roles" },
            { id: "strategies", label: "Sign-in strategies" },
            { id: "mcp", label: "MCP server" },
            { id: "applications", label: "Applications" },
          ],
        },
        legacy: ["/auth/settings"],
      },
      teams: {
        path: "/access/teams",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Teams",
          order: 1,
          keywords: ["members", "grants", "ownership"],
        },
        legacy: ["/auth/teams"],
      },
      profile: {
        path: "/profile",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Profile",
          order: 0,
          keywords: ["account", "name", "email"],
        },
        legacy: ["/auth/profile"],
      },
      changePassword: {
        path: "/profile/password",
        ia: { parentRoute: "auth.profile", label: "Change password" },
        legacy: ["/auth/change-password"],
      },
    },
    { mount: "/settings" },
  ),
);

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
