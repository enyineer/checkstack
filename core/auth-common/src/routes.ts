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
      /**
       * Settings > Organization > Teams and access. Sections (teams, users,
       * roles, applications) are `/settings/access/<section>`. The old
       * `/auth/settings?tab=` URLs are function redirects (see
       * `authSettingsRedirect`), because the target depends on the tab.
       */
      settings: {
        path: "/access",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Teams and access",
          order: 0,
          keywords: [
            "users",
            "roles",
            "permissions",
            "teams",
            "applications",
            "guests",
            "capabilities",
          ],
          sections: [
            { id: "teams", label: "Teams" },
            { id: "users", label: "Users" },
            { id: "roles", label: "Roles" },
            { id: "guests", label: "Guest access" },
            { id: "applications", label: "Applications" },
            { id: "checker", label: "Access checker" },
          ],
        },
      },
      accessSection: {
        path: "/access/:section",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Teams and access",
          listed: false,
        },
      },
      teams: {
        path: "/access/teams",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Teams",
          listed: false,
          keywords: ["members", "grants", "ownership"],
        },
        legacy: ["/auth/teams"],
      },
      /** Settings > Organization > Sign-in: strategies, registration, MCP server. */
      signIn: {
        path: "/sign-in",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Sign-in",
          order: 1,
          keywords: ["SSO", "SAML", "LDAP", "OAuth", "registration", "MCP"],
          sections: [
            { id: "strategies", label: "Sign-in strategies" },
            { id: "registration", label: "Registration" },
            { id: "mcp", label: "MCP server" },
          ],
        },
      },
      signInSection: {
        path: "/sign-in/:section",
        ia: {
          parent: IaNodes.settingsOrganization,
          label: "Sign-in",
          listed: false,
        },
      },
      profile: {
        path: "/profile",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Profile",
          order: 0,
          keywords: ["account", "name", "email", "sessions"],
        },
        legacy: ["/auth/profile"],
      },
      profileSection: {
        path: "/profile/:section",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "Profile",
          listed: false,
        },
      },
      changePassword: {
        path: "/profile/password",
        ia: { parentRoute: "auth.profile", label: "Change password" },
        legacy: ["/auth/change-password"],
      },
      /** Settings > Personal > API tokens (personal access tokens). */
      apiTokens: {
        path: "/api-tokens",
        ia: {
          parent: IaNodes.settingsPersonal,
          label: "API tokens",
          order: 3,
          keywords: ["personal access token", "PAT", "API key"],
        },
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

/**
 * Where an old `/auth/settings?tab=<tab>` URL lands now that the auth
 * settings page is split into Teams and access and Sign-in. Unknown or
 * missing tabs open Teams and access. Other query params are kept.
 */
export function authSettingsRedirect({
  search,
}: {
  search: URLSearchParams;
}): string {
  const tab = search.get("tab") ?? "";
  const rest = new URLSearchParams(search);
  rest.delete("tab");
  const query = rest.toString();
  const signInTabs: Record<string, string> = {
    strategies: "strategies",
    mcp: "mcp",
    registration: "registration",
  };
  const accessTabs = new Set(["users", "roles", "applications", "teams"]);
  let path: string;
  if (tab in signInTabs) {
    path = resolveRoute(authRoutes.routes.signInSection, {
      section: signInTabs[tab],
    });
  } else if (accessTabs.has(tab)) {
    path = resolveRoute(authRoutes.routes.accessSection, { section: tab });
  } else {
    path = resolveRoute(authRoutes.routes.settings);
  }
  return query === "" ? path : `${path}?${query}`;
}

/**
 * Query-aware redirects for old auth URLs (registered by auth-frontend as
 * `FrontendPlugin.redirects`; shared with the redirect-table test).
 */
export const authLegacyRedirects: ReadonlyArray<{
  from: string;
  to: (context: { search: URLSearchParams }) => string;
}> = [
  {
    from: "/auth/settings",
    to: ({ search }) => authSettingsRedirect({ search }),
  },
];
