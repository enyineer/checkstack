import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildAuthAutomationResolvers } from "./automation-options-resolvers";
import {
  ApiRef,
  accessApiRef,
  createFrontendPlugin,
  createSlotExtension,
  TopBarActionsSlot,
  UserMenuItemsSlot,
  ShellHeadlessSlot,
} from "@checkstack/frontend-api";
import {
  LoginPage,
  LoginNavbarAction,
  LogoutMenuItem,
  ProfileMenuItem,
} from "./components/LoginPage";
import { RegisterPage } from "./components/RegisterPage";
import { AuthErrorPage } from "./components/AuthErrorPage";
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

import { KeyRound, LogIn, UserRound, Users2 } from "lucide-react";
import { AccessSettingsPage } from "./components/AccessSettingsPage";
import { SignInSettingsPage } from "./components/SignInSettingsPage";
import { ApiTokensPage } from "./components/api-tokens/ApiTokensPage";
import {
  accessSettingsPage,
  apiTokensSettingsPage,
  authAccess,
  authRoutes,
  authLegacyRedirects,
  pluginMetadata,
  profileSettingsPage,
  signInSettingsPage,
} from "@checkstack/auth-common";
import { resolveRoute, isAccessRuleSatisfied } from "@checkstack/common";
import { OnboardingCheck } from "./components/OnboardingCheck";
import { safeReturnPath } from "./components/return-to.logic";
import { tourChaptersExtension } from "@checkstack/tips-common";
import { authTourContribution } from "@checkstack/auth-common";

/**
 * BetterAuthApi wraps only better-auth client methods.
 * For RPC calls, use rpcApiRef.forPlugin<AuthClient>("auth") directly.
 */
class BetterAuthApi implements AuthApi {
  async signIn(email: string, password: string) {
    const res = await getAuthClientLazy().signIn.email({ email, password });
    if (res.error) {
      const error = new Error(res.error.message || res.error.statusText);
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
      const error = new Error(res.error.message || res.error.statusText);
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
export { describeMissingAccess } from "./lib/missing-access.logic";
export type { MissingAccessAction } from "./lib/missing-access.logic";

// Re-export TeamOwnershipPicker for create forms (choose the owning team).
export { TeamOwnershipPicker } from "./components/TeamOwnershipPicker";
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
export { ResourceManagedBy } from "./components/ResourceManagedBy";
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

// Re-export SessionProvider for App.tsx to wrap the component tree
export { SessionProvider } from "./lib/SessionProvider";

// Re-export the access-rules hook so the app shell (sidebar) can resolve
// nav visibility from the granted rules in one place.
export { useAccessRules } from "./hooks/useAccessRules";
// The team-derived manageable-types set powers capability-aware sidebar gating.
export { useManageableTypes } from "./hooks/useManageableTypes";

// Re-export the auth API ref + its safe default so the host can register the
// default in the core registry (the shell reads `authApiRef` before the auth
// plugin loads). The plugin's own factory overrides the default on register.
export { authApiRef, defaultAuthApi, type AuthApi } from "./api";

export const authPlugin = createFrontendPlugin({
  metadata: pluginMetadata,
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
      chrome: "minimal",
      element: <LoginPage />,
    },
    {
      route: authRoutes.routes.register,
      chrome: "minimal",
      element: <RegisterPage />,
    },
    {
      route: authRoutes.routes.error,
      chrome: "minimal",
      element: <AuthErrorPage />,
    },
    {
      // Settings > Organization > Teams and access. Change-level only: a team
      // manager (or a global manager of teams, users, roles or applications)
      // sees it; a plain team member sees "Your teams" on Profile instead. The
      // sections are gated by the settings shell from `accessSettingsPage`.
      route: authRoutes.routes.settings,
      element: <AccessSettingsPage />,
      nav: {
        icon: Users2,
        isVisible: ({ accessRules, managesAnyTeam }) =>
          managesAnyTeam ||
          isAccessRuleSatisfied(accessRules, authAccess.teams.manage) ||
          isAccessRuleSatisfied(accessRules, authAccess.users.manage) ||
          isAccessRuleSatisfied(accessRules, authAccess.roles.manage) ||
          isAccessRuleSatisfied(accessRules, authAccess.applications),
      },
    },
    { route: authRoutes.routes.accessSection, element: <AccessSettingsPage /> },
    { route: authRoutes.routes.teams, element: <AccessSettingsPage /> },
    {
      route: authRoutes.routes.signIn,
      element: <SignInSettingsPage />,
      nav: {
        icon: LogIn,
        isVisible: ({ accessRules }) =>
          isAccessRuleSatisfied(accessRules, authAccess.strategies) ||
          isAccessRuleSatisfied(accessRules, authAccess.registration),
      },
    },
    { route: authRoutes.routes.signInSection, element: <SignInSettingsPage /> },
    {
      route: authRoutes.routes.forgotPassword,
      chrome: "minimal",
      element: <ForgotPasswordPage />,
    },
    {
      route: authRoutes.routes.resetPassword,
      chrome: "minimal",
      element: <ResetPasswordPage />,
    },
    {
      route: authRoutes.routes.changePassword,
      element: <ChangePasswordPage />,
    },
    {
      route: authRoutes.routes.profile,
      element: <ProfilePage />,
      // Personal page: listed under Settings > Personal for signed-in users.
      nav: {
        icon: UserRound,
        isVisible: ({ isAuthenticated }) => isAuthenticated,
      },
    },
    { route: authRoutes.routes.profileSection, element: <ProfilePage /> },
    {
      route: authRoutes.routes.apiTokens,
      element: <ApiTokensPage />,
      nav: {
        icon: KeyRound,
        isVisible: ({ isAuthenticated }) => isAuthenticated,
      },
    },
    {
      route: authRoutes.routes.onboarding,
      chrome: "minimal",
      element: <OnboardingPage />,
    },
    {
      route: authRoutes.routes.oauthConsent,
      chrome: "minimal",
      element: <OAuthConsentPage />,
    },
  ],
  // The old tabbed auth settings page split into two settings pages; the
  // target depends on `?tab=`.
  redirects: [...authLegacyRedirects],
  settings: {
    pages: [
      { descriptor: profileSettingsPage, sectionLayout: "stack" },
      { descriptor: apiTokensSettingsPage, sectionLayout: "stack" },
      { descriptor: accessSettingsPage, sectionLayout: "tabs" },
      { descriptor: signInSettingsPage, sectionLayout: "tabs" },
    ],
  },
  extensions: [
    tourChaptersExtension({ id: "auth.tour", contribution: authTourContribution }),
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "auth.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildAuthAutomationResolvers },
    }),
    createSlotExtension(TopBarActionsSlot, {
      id: "auth.topbar.account",
      metadata: { position: "account" },
      component: LoginNavbarAction,
    }),
    // Account menu order: Profile 10, Notification preferences 20,
    // Appearance 30, Help 40, About 50, Sign out 100.
    createSlotExtension(UserMenuItemsSlot, {
      id: "auth.user-menu.profile",
      metadata: { priority: 10 },
      component: ProfileMenuItem,
    }),
    createSlotExtension(UserMenuItemsSlot, {
      id: "auth.user-menu.logout",
      // Sign out is the terminal action, so it is pinned last.
      metadata: { priority: 100 },
      component: LogoutMenuItem,
    }),
    createSlotExtension(ShellHeadlessSlot, {
      id: "auth.onboarding-guard",
      component: OnboardingCheck,
    }),
  ],
});
