import { pluginMetadata } from "./plugin-metadata";
import {
  createRoutes,
  mergeRoutes,
  resolveRoute,
  settingsRouteMap,
} from "@checkstack/common";
import {
  accessSettingsPage,
  aiToolsSettingsPage,
  apiTokensSettingsPage,
  profileSettingsPage,
  signInSettingsPage,
} from "./settings";

const AUTH_FLOW = {
  exempt: "auth-flow",
  reason: "Sign-in flow; reached before the app shell",
} as const;

/**
 * Route definitions for the auth plugin. Sign-in flows stay under `/auth`
 * (emailed links and the OAuth consent page must never move); profile and
 * access management are Settings pages.
 */
const authFlowRoutes = createRoutes({
  plugin: pluginMetadata,
  routes: {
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
      /**
       * "This wasn't me": a link code message links here so the owner of the
       * existing account can deny a sign-in that tried to connect to it.
       */
      linkRequestNotMe: {
        path: "/link-requests/:requestId/not-me",
        ia: AUTH_FLOW,
      },
  },
});

// The settings pages' routes come from their descriptors (see `settings.ts`):
// /settings/profile, /settings/api-tokens, /settings/access (+ /teams),
// /settings/sign-in, /settings/ai-tools. The old `/auth/settings?tab=` URLs are function redirects
// (see `authSettingsRedirect`).
export const authRoutes = mergeRoutes(
  mergeRoutes(
    mergeRoutes(
      mergeRoutes(
        mergeRoutes(authFlowRoutes, settingsRouteMap(profileSettingsPage)),
        settingsRouteMap(apiTokensSettingsPage),
      ),
      settingsRouteMap(accessSettingsPage),
    ),
    settingsRouteMap(signInSettingsPage),
  ),
  settingsRouteMap(aiToolsSettingsPage),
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
    registration: "registration",
  };
  const accessTabs = new Set(["users", "roles", "applications", "teams"]);
  let path: string;
  if (tab === "mcp") {
    path = resolveRoute(authRoutes.routes.aiTools);
  } else if (tab in signInTabs) {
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
