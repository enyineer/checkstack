import { resolveUserOptions } from "./automation-options-resolvers";
import { defineTourChapters } from "@checkstack/tips-common";
import {
  ApiRef,
  accessApiRef,
  createFrontendPlugin,
  defineFieldRenderer,
  defineOptionsResolverExtension,
  extensionScope,
  FieldRendererSlot,
  OptionsResolverSlot,
  TopBarActionsSlot,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import {
  LoginPage,
  LoginNavbarAction,
  LogoutMenuItem,
  SettingsMenuItem,
} from "./components/LoginPage";
import { RegisterPage } from "./components/RegisterPage";
import { AuthErrorPage } from "./components/AuthErrorPage";
import { LinkRequestNotMePage } from "./components/LinkRequestNotMePage";
import { ForgotPasswordPage } from "./components/ForgotPasswordPage";
import { ResetPasswordPage } from "./components/ResetPasswordPage";
import { ChangePasswordPage } from "./components/ChangePasswordPage";
import { OnboardingPage } from "./components/OnboardingPage";
import { ProfilePage } from "./components/ProfilePage";
import { OAuthConsentPage } from "./components/OAuthConsentPage";
import { authApiRef, AuthApi, AuthSession } from "./api";
import { getAuthClientLazy } from "./lib/auth-client";
import { AuthAccessApi } from "./lib/AuthAccessApi";
import { useSessionContext } from "./lib/SessionProvider";

import { AccessSettingsPage } from "./components/AccessSettingsPage";
import { SignInSettingsPage } from "./components/SignInSettingsPage";
import { ApiTokensPage } from "./components/api-tokens/ApiTokensPage";
import {
  accessSettingsPage,
  apiTokensSettingsPage,
  AUTH_USER_OPTIONS_RESOLVER,
  authRoutes,
  authLegacyRedirects,
  pluginMetadata,
  profileSettingsPage,
  signInSettingsPage,
} from "@checkstack/auth-common";
import { BUILTIN_FIELD_KINDS, PUBLIC_GATE, resolveRoute } from "@checkstack/common";
import { ResourceField } from "./components/ResourceField";
import { OnboardingCheck } from "./components/OnboardingCheck";
import { safeReturnPath } from "./components/return-to.logic";
import {
  AuthApi as AuthContractApi,
  authContract,
  authTourContribution,
} from "@checkstack/auth-common";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * BetterAuthApi wraps only better-auth client methods.
 * For RPC calls, use rpcApiRef.forPlugin<AuthClient>("auth") directly.
 */
class BetterAuthApi implements AuthApi {
  async signIn(email: string, password: string) {
    const res = await getAuthClientLazy().signIn.email({ email, password });
    if (res.error) {
      // The status tells a refused sign-in from a server that is away.
      const error = Object.assign(
        new Error(res.error.message || res.error.statusText),
        { status: res.error.status },
      );
      error.name = res.error.code || "AuthError";
      return { data: undefined, error };
    }

    const data = res.data as typeof res.data & {
      session?: AuthSession["session"];
    };
    return {
      data: {
        session: data.session || {
          token: data.token,
          id: "session-id",
          userId: data.user.id,
          expiresAt: new Date(),
        },
        user: data.user,
      } as AuthSession,
      error: undefined,
    };
  }

  async signInWithSocial(provider: string) {
    // Use current origin as callback URL (works in dev and production)
    const frontendUrl = globalThis.location?.origin;
    // Land on the page the sign-in link named (`?returnTo=`), if any.
    const returnPath = safeReturnPath({
      search: globalThis.location?.search ?? "",
    });
    await getAuthClientLazy().signIn.social({
      provider,
      callbackURL: `${frontendUrl}${returnPath === "/" ? "" : returnPath}`,
      errorCallbackURL: `${frontendUrl}${resolveRoute(
        authRoutes.routes.error,
      )}`,
    });
  }

  async signOut() {
    await getAuthClientLazy().signOut({
      fetchOptions: {
        onSuccess: () => {
          // Redirect to frontend root after successful logout
          globalThis.location.href = "/";
        },
      },
    });
  }

  async getSession() {
    const res = await getAuthClientLazy().getSession();
    if (res.error) {
      const error = Object.assign(
        new Error(res.error.message || res.error.statusText),
        { status: res.error.status },
      );
      error.name = res.error.code || "AuthError";
      return { data: undefined, error };
    }
    if (!res.data) return { data: undefined, error: undefined };

    return {
      data: res.data as AuthSession,
      error: undefined,
    };
  }

  useSession() {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    return useSessionContext();
  }
}

// Re-export TeamAccessEditor for use in other plugins
export { TeamAccessEditor } from "./components/TeamAccessEditor";
export type { TeamAccessEditorProps } from "./components/TeamAccessEditor";

export type { InheritedFrom } from "./lib/inherited-access.logic";

// The one team role picker (Viewer, Responder, Editor, Owner with one-line
// explanations) and the pure role helpers, so every surface that grants a team
// a role words and restricts it the same way.
export { TeamRolePicker } from "./components/TeamRolePicker";
export type { TeamRolePickerProps } from "./components/TeamRolePicker";
export {
  TEAM_ROLE_OPTIONS,
  offerableTeamRoles,
  roleCan,
  teamRoleLabel,
  teamRoleSummary,
} from "./lib/team-roles.logic";

// Honest missing-access state: "You can view this system but not edit it (needs
// the Editor role): ask an Owner of team Payments." Pass `explainLink` to place
// the access checker's "Why?" link.
export { MissingAccessNotice } from "./components/MissingAccessNotice";
export type { MissingAccessNoticeProps } from "./components/MissingAccessNotice";
export { describeMissingAccess, whoToAsk } from "./lib/missing-access.logic";
// "Ask an Owner of team Payments for access." under an Access denied page.
export { AccessRequestHint } from "./components/AccessRequestHint";
export type { AccessRequestHintProps } from "./components/AccessRequestHint";
export type { MissingAccessAction } from "./lib/missing-access.logic";

// Re-export TeamOwnershipPicker for create forms (choose the owning team).
export {
  TeamOwnershipPicker,
  teamOwnershipPickerReads,
} from "./components/TeamOwnershipPicker";
export type { TeamOwnershipPickerProps } from "./components/TeamOwnershipPicker";

// Maps a failed-create error to an inline message for the ownership picker.
export { teamCreateErrorMessage } from "./lib/teamCreateError";

// "Why can't I?" link for missing-access states: opens a dialog that runs
// `auth.explainAccess` for the signed-in caller (or a named principal) and shows
// what allows or blocks the access and the cheapest fix.
export {
  ExplainAccessLink,
  ExplainAccessDialog,
} from "./components/ExplainAccessLink";
export type {
  ExplainAccessLinkProps,
  ExplainAccessDialogProps,
} from "./components/ExplainAccessLink";

// Read-only "who can change this" indicator for resource detail pages.
export {
  ResourceManagedBy,
  resourceManagedByReads,
} from "./components/ResourceManagedBy";
export type { ResourceManagedByProps } from "./components/ResourceManagedBy";

// Reusable per-row "Scope to team" quick action for any team-scoped resource
// type (systems, groups, environments, ...). Self-gates on `auth.teams.manage`.
export { ScopeToTeamAction } from "./components/ScopeToTeamAction";
export type { ScopeToTeamActionProps } from "./components/ScopeToTeamAction";

// Multi-select counterpart for a management bulk bar: grant a team on many
// resources of one type at once (systems, groups, environments, ...).
export { BulkScopeToTeamAction } from "./components/BulkScopeToTeamAction";
export type { BulkScopeToTeamActionProps } from "./components/BulkScopeToTeamAction";

// Batched per-row owner indicator for management TABLES (no N+1): a hook that
// resolves ownership for many resources of one type in one query, plus a
// compact badge that renders it. Use on a table; use ResourceManagedBy on a
// single detail page.
export { useResourcesManagedBy } from "./hooks/useResourcesManagedBy";
export type {
  UseResourcesManagedByParams,
  UseResourcesManagedByResult,
  ResourceOwnership,
} from "./hooks/useResourcesManagedBy";
export { ResourceOwnerBadge } from "./components/ResourceOwnerBadge";
export { ownershipPhrase } from "./lib/ownership-phrase.logic";
export type {
  OwnershipPhrase,
  OwnershipPhraseInput,
} from "./lib/ownership-phrase.logic";
export type { ResourceOwnerBadgeProps } from "./components/ResourceOwnerBadge";

// Safe-by-default RLAC picker primitive (see .claude/rules/rlac.md): filter a
// resource picker to exactly what the backend will accept, so a team-scoped user
// is never offered a resource the submit would reject. (Capability GATING of
// buttons/pages stays on the `accessApi` hooks + PageLayout, which the pages use
// compoundly - a wrapper component can't sit in a useEffect dep or a per-row
// predicate, so there is deliberately no gate component here.)
export { useManageableResources } from "./hooks/useManageableResources";
export type {
  UseManageableResourcesParams,
  UseManageableResourcesResult,
} from "./hooks/useManageableResources";

export { selectManageable } from "./lib/selectManageable";

// The caller-scoped entity picker (served by `auth.pickResources`): the ONE
// picker behind `field.resource` and every hand-built editor that picks a
// system, health check, ... id (incident/maintenance systems, dependency
// targets). Server-side search + paging; keeps an inaccessible selection.
export {
  ScopedResourcePicker,
  usePickResourcesSource,
  useResourceNames,
  resourceNamesReads,
} from "./components/ScopedResourcePicker";
export type {
  ScopedResourcePickerProps,
  PickResourcesSourceArgs,
} from "./components/ScopedResourcePicker";

// Re-export SessionProvider for App.tsx to wrap the component tree
export { SessionProvider } from "./lib/SessionProvider";

// Re-export the access-rules hook so the app shell (sidebar) can resolve
// nav visibility from the granted rules in one place.
export { useAccessRules } from "./hooks/useAccessRules";
// The team-derived manageable-types set powers capability-aware sidebar gating.
export { useTeamGrants } from "./hooks/useTeamGrants";
export { useGatePrincipal } from "./hooks/useGatePrincipal";

// Re-export the auth API ref + its safe default so the host can register the
// default in the core registry (the shell reads `authApiRef` before the auth
// plugin loads). The plugin's own factory overrides the default on register.
export { authApiRef, defaultAuthApi, type AuthApi } from "./api";

export const authPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
  // Names of the plugin-defined ids the access pages show: resource types
  // ("Health check"), access rules (their description) and sign-in methods.
  displayNames: [
    {
      namespace: "resourceType",
      noun: "resource type",
      resolve: async ({ ids, client }) => {
        const { kinds } = await client(AuthContractApi).getResourceKinds.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          kinds
            .filter((kind) => wanted.has(kind.resourceType))
            .map((kind) => [kind.resourceType, kind.label]),
        );
      },
    },
    {
      namespace: "accessRule",
      noun: "access rule",
      resolve: async ({ ids, client }) => {
        const rules = await client(AuthContractApi).getAccessRules.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          rules
            .filter((rule) => wanted.has(rule.id) && rule.description)
            .map((rule) => [rule.id, rule.description ?? ""]),
        );
      },
    },
    {
      namespace: "authProvider",
      noun: "sign-in method",
      resolve: async ({ ids, client }) => {
        const strategies = await client(AuthContractApi).getStrategies.call({});
        const wanted = new Set(ids);
        return Object.fromEntries(
          strategies
            .filter((strategy) => wanted.has(strategy.id))
            .map((strategy) => [strategy.id, strategy.label]),
        );
      },
    },
  ],
  apis: [
    {
      ref: authApiRef as ApiRef<unknown>,
      factory: () => new BetterAuthApi(),
    },
    {
      ref: accessApiRef as ApiRef<unknown>,
      factory: () => new AuthAccessApi(),
    },
  ],
  routes: [
    {
      route: authRoutes.routes.login,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <LoginPage />,
    },
    {
      route: authRoutes.routes.register,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <RegisterPage />,
    },
    {
      route: authRoutes.routes.error,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <AuthErrorPage />,
    },
    {
      route: authRoutes.routes.forgotPassword,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <ForgotPasswordPage />,
    },
    {
      route: authRoutes.routes.resetPassword,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <ResetPasswordPage />,
    },
    {
      route: authRoutes.routes.onboarding,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <OnboardingPage />,
    },
    {
      route: authRoutes.routes.oauthConsent,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <OAuthConsentPage />,
    },
    {
      // "This wasn't me" from a link code message. Public so a signed-out
      // owner sees a sign-in button that returns here; the page shows the
      // request only to the account it targets.
      route: authRoutes.routes.linkRequestNotMe,
      gate: PUBLIC_GATE,
      chrome: "minimal",
      element: <LinkRequestNotMePage />,
    },
  ],
  // The old tabbed auth settings page split into two settings pages; the
  // target depends on `?tab=`.
  redirects: [...authLegacyRedirects],
  settings: {
    pages: [
      {
        descriptor: profileSettingsPage,
        sectionLayout: "stack",
        load: async () => ({ default: ProfilePage }),
        sectionLoads: { password: async () => ({ default: ChangePasswordPage }) },
      },
      {
        descriptor: apiTokensSettingsPage,
        sectionLayout: "stack",
        load: async () => ({ default: ApiTokensPage }),
      },
      {
        // Change-level only: a team manager (or a global manager of teams,
        // users, roles or applications) sees it; a plain team member sees
        // "Your teams" on Profile instead.
        descriptor: accessSettingsPage,
        sectionLayout: "tabs",
        load: async () => ({ default: AccessSettingsPage }),
        sectionLoads: { teams: async () => ({ default: AccessSettingsPage }) },
        // The full-page role editor (create, duplicate, edit).
        subRouteLoads: {
          "/role/new": () =>
            import("./components/RoleEditorPage").then((m) => ({
              default: m.RoleEditorPage,
            })),
          "/role/:roleId": () =>
            import("./components/RoleEditorPage").then((m) => ({
              default: m.RoleEditorPage,
            })),
        },
      },
      {
        descriptor: signInSettingsPage,
        sectionLayout: "tabs",
        load: async () => ({ default: SignInSettingsPage }),
        // The full-page setup of one sign-in method.
        subRouteLoads: {
          "/strategy/:strategyId": () =>
            import("./components/SignInMethodSetupPage").then((m) => ({
              default: m.SignInMethodSetupPage,
            })),
        },
      },
    ],
  },
  extensions: [
    defineTourChapters({ scope: ext, contribution: authTourContribution }),
    // Every `field.resource(...)` field in every form renders this picker.
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.resource",
      ...defineFieldRenderer({ kind: BUILTIN_FIELD_KINDS.resource, component: ResourceField }),
    }),
    // Every `field.options(AUTH_USER_OPTIONS_RESOLVER)` field lists users.
    ext.metadata(OptionsResolverSlot, {
      id: "options.users",
      metadata: defineOptionsResolverExtension({
        resolver: AUTH_USER_OPTIONS_RESOLVER,
        resolve: resolveUserOptions,
      }),
    }),
    ext.slot(TopBarActionsSlot, {
      id: "topbar.account",
      metadata: { position: "account" },
      component: LoginNavbarAction,
      // Signed-out visitors get the Sign in button; the profile only tells
      // whether "Change password" is offered.
      optionalReads: [authContract.getCurrentUserProfile],
    }),
    // Account menu order: Settings 10, Help 40, About 50, Sign out 100.
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.settings",
      metadata: { order: 10 },
      component: SettingsMenuItem,
    }),
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.logout",
      // Sign out is the terminal action, so it is pinned last.
      metadata: { order: 100 },
      component: LogoutMenuItem,
    }),
    ext.headless({
      id: "onboarding-guard",
      component: OnboardingCheck,
      optionalReads: [authContract.getOnboardingStatus],
    }),
  ],
});
