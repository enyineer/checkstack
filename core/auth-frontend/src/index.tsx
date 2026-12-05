import { AutomationOptionsResolverSlot } from "@checkstack/automation-common";
import { buildAuthAutomationResolvers } from "./automation-options-resolvers";
import {
  ApiRef,
  accessApiRef,
  createFrontendPlugin,
  createSlotExtension,
  NavbarRightSlot,
  UserMenuItemsSlot,
  NavbarLeftSlot,
  NavGroups,
} from "@checkstack/frontend-api";
import {
  LoginPage,
  LoginNavbarAction,
  LogoutMenuItem,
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

import { Settings2, Users2 } from "lucide-react";
import { AuthSettingsPage } from "./components/AuthSettingsPage";
import { TeamsPage } from "./components/TeamsPage";
import {
  authAccess,
  authRoutes,
  pluginMetadata,
} from "@checkstack/auth-common";
import { resolveRoute, isAccessRuleSatisfied } from "@checkstack/common";
import {
  CatalogSystemActionsSlot,
  CatalogSystemBulkActionsSlot,
  SystemMetaSlot,
} from "@checkstack/catalog-common";
import { IncidentDetailsSlot } from "@checkstack/incident-common";
import { MaintenanceDetailsSlot } from "@checkstack/maintenance-common";
import { HealthCheckConfigDetailsSlot } from "@checkstack/healthcheck-common";
import { BulkScopeToTeamSystems } from "./components/BulkScopeToTeamSystems";
import { ScopeSystemToTeamAction } from "./components/ScopeSystemToTeamAction";
import { SystemAccessMeta } from "./components/SystemAccessMeta";
import { IncidentAccessMeta } from "./components/IncidentAccessMeta";
import { MaintenanceAccessMeta } from "./components/MaintenanceAccessMeta";
import { HealthCheckConfigAccessMeta } from "./components/HealthCheckConfigAccessMeta";
import { OnboardingCheck } from "./components/OnboardingCheck";
import { safeReturnPath } from "./components/return-to.logic";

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

// Re-export TeamOwnershipPicker for create forms (choose the owning team).
export { TeamOwnershipPicker } from "./components/TeamOwnershipPicker";
export type { TeamOwnershipPickerProps } from "./components/TeamOwnershipPicker";

// Maps a failed-create error to an inline message for the ownership picker.
export { teamCreateErrorMessage } from "./lib/teamCreateError";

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
      element: <LoginPage />,
    },
    {
      route: authRoutes.routes.register,
      element: <RegisterPage />,
    },
    {
      route: authRoutes.routes.error,
      element: <AuthErrorPage />,
    },
    {
      route: authRoutes.routes.settings,
      element: <AuthSettingsPage />,
      nav: {
        group: NavGroups.settings,
        order: 3,
        icon: Settings2,
        label: "Auth Settings",
        accessRule: authAccess.strategies,
      },
    },
    {
      // Standalone team management — reachable by a global `teams.read` holder OR
      // any user who is a member/manager of at least one team. `getTeams`
      // self-scopes, so a team manager with no global rule opens it to manage
      // their own team(s) without the admin rules the Auth Settings page
      // requires. A user in no team (and no global rule) does NOT see it.
      route: authRoutes.routes.teams,
      element: <TeamsPage />,
      nav: {
        group: NavGroups.settings,
        order: 2,
        icon: Users2,
        label: "Teams",
        isVisible: ({ accessRules, isInAnyTeam }) =>
          isInAnyTeam ||
          isAccessRuleSatisfied(accessRules, authAccess.teams.read),
      },
    },
    {
      route: authRoutes.routes.forgotPassword,
      element: <ForgotPasswordPage />,
    },
    {
      route: authRoutes.routes.resetPassword,
      element: <ResetPasswordPage />,
    },
    {
      route: authRoutes.routes.changePassword,
      element: <ChangePasswordPage />,
    },
    {
      route: authRoutes.routes.profile,
      element: <ProfilePage />,
    },
    {
      route: authRoutes.routes.onboarding,
      element: <OnboardingPage />,
    },
    {
      route: authRoutes.routes.oauthConsent,
      element: <OAuthConsentPage />,
    },
  ],
  extensions: [
    createSlotExtension(AutomationOptionsResolverSlot, {
      id: "auth.automation-options-resolvers",
      component: () => null,
      metadata: { buildResolvers: buildAuthAutomationResolvers },
    }),
    {
      id: "auth.navbar.action",
      slot: NavbarRightSlot,
      component: LoginNavbarAction,
    },
    createSlotExtension(UserMenuItemsSlot, {
      id: "auth.user-menu.logout",
      // Logout is the terminal action, so it is pinned last in the section.
      metadata: { priority: 100 },
      component: LogoutMenuItem,
    }),
    createSlotExtension(NavbarLeftSlot, {
      id: "auth.onboarding-guard",
      component: OnboardingCheck,
    }),
    createSlotExtension(CatalogSystemBulkActionsSlot, {
      id: "auth.catalog.system-bulk-scope-to-team",
      component: BulkScopeToTeamSystems,
    }),
    createSlotExtension(CatalogSystemActionsSlot, {
      id: "auth.catalog.system-scope-to-team",
      component: ScopeSystemToTeamAction,
    }),
    createSlotExtension(SystemMetaSlot, {
      id: "auth.catalog.system-access-meta",
      component: SystemAccessMeta,
    }),
    createSlotExtension(IncidentDetailsSlot, {
      id: "auth.incident.access-meta",
      component: IncidentAccessMeta,
    }),
    createSlotExtension(MaintenanceDetailsSlot, {
      id: "auth.maintenance.access-meta",
      component: MaintenanceAccessMeta,
    }),
    createSlotExtension(HealthCheckConfigDetailsSlot, {
      id: "auth.healthcheck.config-access-meta",
      component: HealthCheckConfigAccessMeta,
    }),
  ],
});
