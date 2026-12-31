import { createSettingsService, type ResourceInheritanceRegistry } from "@checkstack/backend-api/host";
import {
  getStrategyEnabled,
  setStrategyEnabled,
} from "./strategy-enabled";
import {
  isStrategyConfigured,
  resolveStrategySetup,
  sortStrategies,
  strategyClientFlow,
  strategyMeta,
  strategyRequiresManualRegistration,
  strategySupportsConnect,
} from "./strategy-dto";
import type { AuthStrategyRegistry } from "./strategy-registry";
import { ORPCError } from "@orpc/server";
import { parseRuleId, usersWithObjectAccess } from "./users-with-object-access";
import {
  type AuthUser,
  type RealUser,
  type EmitHookFn,
  type ConfigService,
  type SettingsService,
  storedSecretFieldsOf,
  implementContract,
  coreHooks,
  notFound,
  containsPattern,
  credentialCoversRule,
  resourceNamesOf,
} from "@checkstack/backend-api";
import {
  authContract,
  PASSWORD_ACCOUNT_PROVIDER_ID,
  passwordSchema,
  authAccess,
  isApplicationBindable,
  mcpOAuthSettings,
  registrationSettings } from "@checkstack/auth-common";
import {
  isAccessRuleSatisfied,
  isRuleGranted,
  countLabel,
  extractErrorMessage,
  teamRolesSatisfying,
  resolveOptionalText,
  resolveText,
  type CapabilityDefinition,
  type TeamRole,
  type Text,
  toJsonSchema,
  unknownName,
  noLongerExistsText,
} from "@checkstack/common";
import { decideTeamReadable, teamsVouchedByManagers } from "./team-principal";
import {
  canMintPersonalAccessToken,
  createPersonalAccessTokenStore,
  type PersonalAccessTokenStore,
} from "./personal-access-tokens";
import { hashPassword } from "better-auth/crypto";
import * as schema from "./schema";
import { DISABLED_ACCOUNT_MESSAGE, isUserDisabled } from "./disabled-accounts";
import { searchPermitted } from "./search-permitted";
import { TeamNotFoundError, RelationTupleStore } from "./relation-tuple-store";
import { aggregateApplicationUsage } from "./application-usage";
import { createFilterAccessibleIds } from "@checkstack/command-backend-api";
import type { ApplicationUsageContributor } from "@checkstack/auth-backend-api";
import { createExplainAccess, type ProcedureResolver } from "./explain-access-handler";

/** Narrow the store's string relation to the team-role union. */
function asRelation(r: string): TeamRole {
  switch (r) {
    case "owner":
    case "editor":
    case "responder": {
      return r;
    }
    default: {
      return "viewer";
    }
  }
}
import { count, eq, inArray, and, or, ilike, isNull, sql } from "drizzle-orm";
import type {
  SafeDatabase,
  ResourceResolver,
} from "@checkstack/backend-api";
import {
  enrichUser,
  enrichApplicationPrincipal as resolveApplicationPrincipal,
  resolveAllApplicationAccessRules,
} from "./utils/user";
import { RoleMembershipStore } from "./role-membership-store";
import { type AuthCache, createNoopAuthCache } from "./auth-cache";
import {
  assertCallerHoldsRules,
  assertCallerInTeamsOf,
  assertMayRemoveRoles,
  isWildcardOrService,
  mayActAsUser,
  NO_TEAM_AUTHORITY,
  type TeamAuthority,
} from "./delegation";
import { checkSignInLockout } from "./external-login";
import {
  applyExternalLogin,
  bindLinkIntent as bindLinkIntentRow,
  createLinkIntent as createLinkIntentRow,
  decideLinkRequests,
  listIdentityAuditEvents,
  recordIdentityAudit,
  listLinkRequests,
  markEmailsVerified,
  hasAdminSetPassword,
  takeOverBootstrapAccount,
  refreshEmailVerified,
} from "./account-linking-store";
import {
  BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
  IDENTITY_OWNED_BY_OTHER_USER_MESSAGE,
  isPlaceholderEmail,
  LINK_INTENT_INVALID_MESSAGE,
  LINK_REQUEST_PENDING_MESSAGE,
} from "@checkstack/auth-common";
import {
  CLIENT_IP_HEADER,
  clearLinkFlowCookieHeader,
  runStrategyTest,
  isSecureBaseUrl,
  readLinkFlowToken,
  resolveClientIp,
  trustedProxyHopsFromEnv,
} from "@checkstack/auth-backend-api";
import type { LinkByCodeService } from "./link-by-code";
import {
  assertMayConfigureStrategy,
  assertSecretsStayWithDestination,
} from "./strategy-config-guard";
import {
  isLoginAllowed,
  releaseLoginAttempt as releaseLoginAttemptRow,
  reserveLoginAttempt as reserveLoginAttemptRow,
  loginThrottleKey,
  recordLoginFailure as recordLoginFailureRow,
} from "./login-throttle";
import { consumeOneTimeId as consumeOneTimeIdRow } from "./one-time-id-store";
import { resolvableResourceIds } from "./resource-name-scope";
import {
  describeSelected,
  pickPage,
  excludeFromPickScope,
  linkedChildIds,
  restrictPickScope,
  pickRuleId,
  resolvePickScope,
  type PickAction,
  type PickPrincipal,
} from "./pick-resources";
import {
  createAccountSessionService,
  revokeEveryCredentialOfUser,
  type AccountSessionService,
} from "./account-sessions";
import { revokeAccountSession, signOutEverywhere } from "./session-revocation";

/**
 * Type guard to check if user is a RealUser (not a service).
 */
function isRealUser(user: AuthUser | undefined): user is RealUser {
  return user?.type === "user";
}

import {
  ADMIN_ROLE_ID,
  DEFAULT_ROLE_ID,
  LEGACY_USERS_ROLE_ID,
  ANONYMOUS_ROLE_ID,
  APPLICATIONS_ROLE_ID,
} from "./role-ids";
import { ROLE_MODEL_CONVERSION_KEY } from "./role-conversion";
import { authAuditHooks, authGrantHooks, roleKindOf } from "@checkstack/auth-common";
import {
  loadEffectiveRoleRules,
  EMPTY_CAPABILITY_REGISTRY,
} from "./role-rules";
import {
  createRoleRepository,
  type RoleRepository,
} from "./role-repository";
import {
  assertCallerMayGrant,
  assertValidDraft,
  buildCapabilityCatalog,
  describeRole,
  draftOfRecord,
  mergeDraft,
  previewRoleChange as previewRoleChangeFor,
  rulesOfDraft,
  toDefinitionWrite,
  validateDefinitionDraft,
  type RoleDefinitionDraft,
} from "./roles-service";

/**
 * Value for the legacy, now-nullable `account.issuer` column (Better Auth
 * 1.7.0-1.7.2 format). Better Auth 1.7.3+ no longer reads it; we still fill it
 * for the accounts we write ourselves so a pod on the previous release (during
 * a rolling deploy) still finds them.
 */
function legacyLocalAccountIssuer(providerId: string): string {
  return `local:${providerId}`;
}

/** Whether the caller holds the role itself (and is not a platform admin). */
function callerHoldsRoleWithoutWildcard({
  caller,
  roleId,
}: {
  caller: AuthUser | undefined;
  roleId: string;
}): boolean {
  const roles = isRealUser(caller) ? caller.roles || [] : [];
  return roles.includes(roleId) && !isWildcardOrService(caller);
};

/**
 * Creates the auth router using contract-based implementation.
 *
 * Auth and access rules are automatically enforced via autoAuthMiddleware
 * based on the contract's meta.userType and meta.access.
 */
const os = implementContract(authContract);

/**
 * Check if platform-wide registration is currently allowed.
 *
 * @param settings - The auth plugin's settings service
 * @returns true if registration is allowed, false otherwise
 */
async function isRegistrationAllowed(
  settings: SettingsService,
): Promise<boolean> {
  const { allowRegistration } = await settings.get(registrationSettings);
  return allowRegistration;
}

/**
 * Generate a cryptographically secure 32-character secret for API applications.
 */
function generateSecret(): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => chars[byte % chars.length]).join("");
}

/** The calling service's plugin id (a `-backend` suffix is tolerated), or throw. */
function callerPluginIdOf(user: AuthUser | undefined): string {
  return servicePluginIdOf(user).replace(/-backend$/, "");
}

/** Service caller's plugin id, or throw (service-only procedures). */
function servicePluginIdOf(user: AuthUser | undefined): string {
  if (user?.type !== "service") {
    throw new ORPCError("UNAUTHORIZED", {
      message: "This endpoint is only callable by services.",
    });
  }
  return user.pluginId;
}

/**
 * True when the caller may read EVERY team: a trusted service, or a real user
 * whose grants satisfy the global `auth.teams.read` rule - i.e. `*`, the rule
 * itself, or `auth.teams.manage` (manage implies read, per `isAccessRuleSatisfied`).
 * A user without it is scoped to the teams they are a member or manager of.
 */
function hasGlobalTeamsRead(user: AuthUser | undefined): boolean {
  if (user?.type === "service") return true;
  return isAccessRuleSatisfied(user?.accessRules ?? [], authAccess.teams.read);
}

async function assertTeamManagementAccess({
  user,
  teamId,
  internalDb,
}: {
  user: AuthUser | undefined;
  teamId: string;
  internalDb: SafeDatabase<typeof schema>;
}): Promise<void> {
  // Services are trusted via middleware
  if (user?.type === "service") return;

  const hasGlobalManage = isRuleGranted({
    granted: user?.accessRules ?? [],
    rule: authAccess.teams.manage.qualifiedId,
  });

  if (hasGlobalManage) return; // Global manage allows all teams

  // Check if user is a manager of this specific team
  if (isRealUser(user)) {
    const [managerRecord] = await internalDb
      .select()
      .from(schema.teamManager)
      .where(
        and(
          eq(schema.teamManager.teamId, teamId),
          eq(schema.teamManager.userId, user.id),
        ),
      )
      .limit(1);

    if (managerRecord) return; // Is team manager
  }

  throw new ORPCError("FORBIDDEN", {
    message: "You do not have permission to manage this team",
  });
}

/** The authenticated real user, or 401 (services never own sessions). */
function requireRealUser(user: AuthUser | undefined): RealUser {
  if (!isRealUser(user)) {
    throw new ORPCError("UNAUTHORIZED", { message: "Not authenticated" });
  }
  return user;
}

/** Default when no session resolver is wired (tests): no current session. */
async function noCurrentSession(): Promise<string | undefined> {
  return;
}

/** Private objects a refusal names before it says "and N more". */
const MAX_NAMED_OBJECTS = 20;

const DEFAULT_LOGGER = {
  info: () => {},
  error: () => {},
  debug: () => {},
};

/** A grant for a team that does not exist is a NOT_FOUND, not a stray row. */
async function refuseUnknownTeam(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch (error) {
    if (error instanceof TeamNotFoundError) throw notFound({ what: "Team" });
    throw error;
  }
}

/** `user.email` equals `email`, ignoring case (matches `user_email_lower_uidx`). */
function emailEqualsIgnoringCase(email: string) {
  return sql`lower(${schema.user.email}) = lower(${email})`;
}

function linkFlowTokenOf(headers: Headers | undefined): string | undefined {
  return readLinkFlowToken({ cookieHeader: headers?.get("cookie") });
}

/** The public base URL the admin registers callbacks under (`BASE_URL`). */
function strategySetupBaseUrl(): string {
  const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
  return baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
}

export const createAuthRouter = (
  internalDb: SafeDatabase<typeof schema>,
  strategyRegistry: AuthStrategyRegistry,
  reloadAuthFn: () => Promise<void>,
  configService: ConfigService,
  accessRuleRegistry: {
    getAccessRules: () => {
      id: string;
      description?: string;
      isPublic?: boolean;
      /** Whether an anonymous caller can actually use this rule (a public RPC requires it). */
      anonymousUsable?: boolean;
    }[];
    /**
     * The capability registry (identical on every pod for one version). Presets
     * and capability-based roles resolve their rules against it. Optional in
     * tests (defaults to an empty registry).
     */
    getCapabilities?: () => readonly CapabilityDefinition[];
    /** Team-scopable resource kinds for the teams admin UI (optional in tests). */
    getResourceKinds?: () => {
      resourceType: string;
      label: Text;
      /** Plural of `label` ("Health checks"). */
      labelPlural: Text;
      pluginId: string;
      createCapable: boolean;
    }[];
  },
  getBetterAuth: () =>
    { handler: (request: Request) => Promise<Response> } | undefined,
  logger: {
    info: (msg: string, metadata?: Record<string, unknown>) => void;
    error: (msg: string, metadata?: Record<string, unknown>) => void;
    debug: (msg: string, metadata?: Record<string, unknown>) => void;
  } = DEFAULT_LOGGER,
  /**
   * Cross-plugin resource resolver registry (optional in tests). Lets the Teams
   * UI render grants by name and search resources to grant. Each owning plugin
   * populates it at init.
   */
  resourceResolverRegistry?: {
    get(resourceType: string): ResourceResolver | undefined;
    /**
     * Team access inheritance (child type -> parent system), contributed by the
     * domain plugins. Absent in tests that only exercise direct grants.
     */
    inheritance?: ResourceInheritanceRegistry;
  },
  /**
   * Shared auth read-path cache. Defaults to a no-op cache (uncached, no-op
   * invalidation) for test harnesses that don't exercise the role/user caches;
   * production ALWAYS passes the real {@link createAuthCache}.
   */
  authCache: AuthCache = createNoopAuthCache(),
  sessionDeps: {
    /**
     * The caller's own browser session id, read from the request cookie and
     * verified against the database (not the cookie cache). Undefined for
     * bearer-token callers and in tests that don't exercise it.
     */
    resolveCurrentSessionId?: (
      headers: Headers | undefined,
    ) => Promise<string | undefined>;
    /** Session store; defaults to the real one on `internalDb`. */
    accountSessions?: AccountSessionService;
    /** Personal access token store; defaults to the real one on `internalDb`. */
    patStore?: PersonalAccessTokenStore;
    /** Role reads; defaults to the real one on `internalDb` (a test seam). */
    roleRepository?: RoleRepository;
    /**
     * Looks up a procedure of any plugin contract (for `explainAccess` on a
     * procedure). Absent in tests that do not explain procedures.
     */
    resolveProcedure?: ProcedureResolver;
    /**
     * "Send me a code" on the waiting page (account linking case (d)).
     * Absent in tests that do not exercise it; its procedures then fail.
     */
    linkByCode?: LinkByCodeService;
    /**
     * Emits a hook outside a request (a plugin detaching something from its
     * last system). Undefined until every plugin is ready, and in tests.
     */
    getEmitHook?: () => EmitHookFn | undefined;
    /** What other plugins report running as an application. */
    listApplicationUsageContributors?: () => readonly ApplicationUsageContributor[];
  } = {},
) => {
  // Typed reads of the auth plugin's `defineSettings` rows (registration, MCP).
  const settings = createSettingsService({ config: configService });
  const accountSessions =
    sessionDeps.accountSessions ??
    createAccountSessionService({ db: internalDb });
  const resolveCurrentSessionId =
    sessionDeps.resolveCurrentSessionId ?? noCurrentSession;
  const patStore =
    sessionDeps.patStore ??
    createPersonalAccessTokenStore({ db: internalDb });
  // The single sanctioned writer of role / role_access_rule / user_role. Every
  // mutation of those tables MUST go through this store so the write and its
  // shared-cache invalidation can never drift apart (enforced by the
  // `no-direct-role-membership-writes` lint rule).
  const roleMembershipStore = new RoleMembershipStore(internalDb, authCache);

  const getCapabilities = (): readonly CapabilityDefinition[] =>
    (accessRuleRegistry.getCapabilities ?? EMPTY_CAPABILITY_REGISTRY)();
  const roleRepository =
    sessionDeps.roleRepository ?? createRoleRepository({ db: internalDb });

  /**
   * Effective access rules granted by a set of roles (the admin role grants
   * `*`; presets and capability-based roles resolve against the capability
   * registry). Used by the delegation guard (a caller may only hand out rules
   * they hold themselves).
   */
  const resolveRoleRules = async (roleIds: readonly string[]) => {
    const rulesByRole = await loadEffectiveRoleRules({
      runner: internalDb,
      roleIds,
      registry: getCapabilities(),
    });
    return [...new Set([...rulesByRole.values()].flat())];
  };

  // Public endpoint for enabled strategies (no authentication required)
  const getEnabledStrategies = os.getEnabledStrategies.handler(async () => {
    const registeredStrategies = sortStrategies({
      strategies: strategyRegistry.list(),
    });

    const enabledStrategies = await Promise.all(
      registeredStrategies.map(async (strategy) => {
        const enabled = await getStrategyEnabled({ strategy, configService });
        return {
          ...strategyMeta({ strategy }),
          kind: strategy.kind,
          enabled,
          requiresManualRegistration: strategyRequiresManualRegistration({
            strategy,
          }),
          clientFlow: strategyClientFlow({ strategy }),
          supportsConnect: strategySupportsConnect({ strategy }),
        };
      }),
    );

    // Filter to only return enabled strategies
    return enabledStrategies
      .filter((s) => s.enabled)
      .map(({ enabled: _enabled, ...rest }) => rest);
  });

  // The configurable "anonymous" role's grants - what an unauthenticated visitor
  // is allowed. Same `roleAccessRule` store the enriched `user.accessRules` is
  // built from, so the format matches and the frontend's access checks behave
  // identically for guests and users.
  const loadAnonymousAccessRules = async (): Promise<string[]> => {
    const rules = await resolveRoleRules([ANONYMOUS_ROLE_ID]);
    return rules.toSorted();
  };

  /** Whether the user is a manager of at least one team (`team_manager` row). */
  const userManagesAnyTeam = async (userId: string): Promise<boolean> => {
    const [managerRow] = await internalDb
      .select({ teamId: schema.teamManager.teamId })
      .from(schema.teamManager)
      .where(eq(schema.teamManager.userId, userId))
      .limit(1);
    return !!managerRow;
  };

  const accessRulesHandler = os.getMyAccessRules.handler(async ({ context }) => {
    const user = context.user;
    // An API application holds its own rules and teams.
    if (user?.type === "application") {
      return {
        accessRules: user.accessRules ?? [],
        isInAnyTeam: (user.teamIds?.length ?? 0) > 0,
        managesAnyTeam: false,
      };
    }
    // Anonymous callers get the anonymous role's effective rules (NOT empty), so
    // the UI can gate on what a guest may actually do.
    if (!isRealUser(user)) {
      return {
        accessRules: await loadAnonymousAccessRules(),
        isInAnyTeam: false,
        managesAnyTeam: false,
      };
    }
    // `managesAnyTeam` reveals the Teams and access settings page to a team
    // manager who holds no global rule (a plain member can only read their
    // teams, so they get no settings page). `isInAnyTeam` counts members AND
    // managers (managers are not necessarily members, and `user.teamIds` is
    // membership-only).
    const managesAnyTeam = await userManagesAnyTeam(user.id);
    const isInAnyTeam = managesAnyTeam || (user.teamIds?.length ?? 0) > 0;
    return { accessRules: user.accessRules || [], isInAnyTeam, managesAnyTeam };
  });

  const getUsers = os.getUsers.handler(async ({ input }) => {
    const q = input?.query?.trim();
    const pattern = q ? containsPattern(q) : undefined;
    const baseQuery = internalDb.select().from(schema.user);
    const filtered = baseQuery.where(
      and(
        pattern
          ? or(
              ilike(schema.user.name, pattern),
              ilike(schema.user.email, pattern),
            )
          : undefined,
        input?.includeDisabled ? undefined : isNull(schema.user.disabledAt),
      ),
    );
    const users = await (input?.limit ? filtered.limit(input.limit) : filtered);
    if (users.length === 0) return [];

    const userRoles = await internalDb
      .select()
      .from(schema.userRole)
      .where(
        inArray(
          schema.userRole.userId,
          users.map((u) => u.id),
        ),
      );

    return users.map((u) => ({
      ...u,
      disabled: !!u.disabledAt,
      roles: userRoles
        .filter((ur) => ur.userId === u.id)
        .map((ur) => ur.roleId),
    }));
  });

  const searchUsers = os.searchUsers.handler(async ({ input, context }) => {
    // The contract gates this `access: []` (any authenticated caller passes the
    // middleware) so team managers - who hold no global rule - aren't 403'd, but
    // that alone would let any logged-in user enumerate the full user directory
    // (names + emails). This endpoint exists only to feed the team add-member
    // picker, so we further restrict it HERE to callers who actually administer a
    // team: a global team-manager (admin) OR a manager of at least one specific
    // team. A plain member with no management role has no reason to search the
    // directory and is denied.
    const user = context.user;
    if (user?.type === "service") {
      // Trusted S2S caller; no directory restriction.
    } else {
      const hasGlobalManage = isRuleGranted({
        granted: user?.accessRules ?? [],
        rule: authAccess.teams.manage.qualifiedId,
      });
      if (!hasGlobalManage) {
        let managesAnyTeam = false;
        if (isRealUser(user)) {
          const [managerRecord] = await internalDb
            .select({ teamId: schema.teamManager.teamId })
            .from(schema.teamManager)
            .where(eq(schema.teamManager.userId, user.id))
            .limit(1);
          managesAnyTeam = !!managerRecord;
        }
        if (!managesAnyTeam) {
          throw new ORPCError("FORBIDDEN", {
            message:
              "Searching the user directory requires managing at least one team.",
          });
        }
      }
    }

    const q = input.query.trim();
    if (q.length === 0) return [];
    const pattern = containsPattern(q);
    const rows = await internalDb
      .select({
        id: schema.user.id,
        name: schema.user.name,
        email: schema.user.email,
      })
      .from(schema.user)
      .where(
        and(
          or(ilike(schema.user.name, pattern), ilike(schema.user.email, pattern)),
          // A disabled account is not offered as a member or an assignee.
          isNull(schema.user.disabledAt),
        ),
      )
      .limit(20);
    return rows;
  });

  /**
   * The rule of deleting a user, for every other action on somebody's account:
   * only an administrator may act on an administrator.
   */
  const assertMayActOnUser = async ({
    caller,
    userId,
  }: {
    caller: AuthUser | undefined;
    userId: string;
  }): Promise<void> => {
    if (isWildcardOrService(caller)) return;
    const rows = await internalDb
      .select({ roleId: schema.userRole.roleId })
      .from(schema.userRole)
      .where(eq(schema.userRole.userId, userId));
    assertMayRemoveRoles({
      caller,
      currentRoleIds: rows.map((row) => row.roleId),
      nextRoleIds: [],
    });
  };

  const setUserDisabled = os.setUserDisabled.handler(async ({ input, context }) => {
    const caller = requireRealUser(context.user);
    const { userId, disabled } = input;
    if (disabled && caller.id === userId) {
      throw new ORPCError("FORBIDDEN", {
        message: "You cannot disable your own account. Ask another administrator.",
      });
    }
    await assertMayActOnUser({ caller, userId });

    const sessionIds = await internalDb.transaction(async (tx) => {
      // The administrators lock first: two administrators disabling each other
      // at once must not leave nobody.
      if (disabled) {
        await roleMembershipStore.assertNotLastAdministrator({ runner: tx, userId });
      }
      const [current] = await tx
        .select({ disabledAt: schema.user.disabledAt })
        .from(schema.user)
        .where(eq(schema.user.id, userId))
        .limit(1);
      if (!current) {
        throw new ORPCError("NOT_FOUND", { message: "This user no longer exists." });
      }
      if (!!current.disabledAt === disabled) return [];
      const now = new Date();
      await tx
        .update(schema.user)
        .set({ disabledAt: disabled ? now : null, updatedAt: now })
        .where(eq(schema.user.id, userId));
      // Also on enabling, so a session opened while disabling never revives.
      const ended = await tx
        .delete(schema.session)
        .where(eq(schema.session.userId, userId))
        .returning({ id: schema.session.id });
      await recordIdentityAudit({
        runner: tx,
        actorId: caller.id,
        action: disabled ? "user-disabled" : "user-enabled",
        targetUserId: userId,
        details: {},
        now,
      });
      return ended.map((row) => row.id);
    });

    await authCache.markSessionsRevoked(sessionIds);
    await authCache.invalidateUserRoles(userId);
    if (disabled) {
      await context.emitHook({ hook: coreHooks.signInsRevoked, payload: {} });
    }
    return { disabled };
  });

  const listUserAccessTokens = os.listUserAccessTokens.handler(async ({ input }) => ({
    tokens: await patStore.list({ userId: input.userId }),
  }));

  const revokeUserAccessTokens = os.revokeUserAccessTokens.handler(
    async ({ input, context }) => {
      const caller = requireRealUser(context.user);
      const { userId, tokenId } = input;
      await assertMayActOnUser({ caller, userId });
      const tokens = await patStore.list({ userId });
      const revoked = [];
      for (const token of tokens) {
        if (token.revokedAt || (tokenId && token.id !== tokenId)) continue;
        if (await patStore.revoke({ userId, id: token.id })) revoked.push(token);
      }
      if (revoked.length === 0) return { revoked: 0 };
      await recordIdentityAudit({
        runner: internalDb,
        actorId: caller.id,
        action: "user-access-revoked",
        targetUserId: userId,
        details: { tokenIds: revoked.map((token) => token.id) },
      });
      for (const token of revoked) {
        await context.emitHook({
          hook: authAuditHooks.personalAccessTokenChanged,
          payload: {
            action: "revoked",
            tokenId: token.id,
            userId,
            name: token.name,
            prefix: token.prefix,
            expiresAt: token.expiresAt.toISOString(),
          },
        });
      }
      return { revoked: revoked.length };
    },
  );

  const deleteUser = os.deleteUser.handler(async ({ input: { id }, context }) => {
    if (isRealUser(context.user) && context.user.id === id) {
      throw new ORPCError("FORBIDDEN", {
        message: "You cannot delete your own account. Ask another administrator.",
      });
    }

    // Deleting an administrator takes the Admin role away from them, which only
    // an administrator may do (see `updateUserRoles`).
    if (!isWildcardOrService(context.user)) {
      const currentRows = await internalDb
        .select({ roleId: schema.userRole.roleId })
        .from(schema.userRole)
        .where(eq(schema.userRole.userId, id));
      assertMayRemoveRoles({
        caller: context.user,
        currentRoleIds: currentRows.map((row) => row.roleId),
        nextRoleIds: [],
      });
    }

    // Delete user and all related records in a transaction. Several foreign keys
    // are "ON DELETE no action", so what refers to the user goes first
    // (`delete-user.it.test.ts` fails when a new one is forgotten).
    const revokedSessionIds = await internalDb.transaction(async (tx) => {
      // Delete user roles (via the store, which owns writes to `user_role`, and
      // which refuses the last administrator under a lock).
      await roleMembershipStore.deleteUserMemberships({
        runner: tx,
        userId: id,
      });

      const { browserSessionIds } = await revokeEveryCredentialOfUser({
        tx,
        userId: id,
        now: new Date(),
      });
      await tx
        .delete(schema.oauthClient)
        .where(eq(schema.oauthClient.userId, id));

      // An API application outlives the person who created it: other systems
      // use it. The administrator who deletes the account takes it over.
      if (isRealUser(context.user)) {
        await tx
          .update(schema.application)
          .set({ createdById: context.user.id })
          .where(eq(schema.application.createdById, id));
      }

      // Delete accounts
      await tx.delete(schema.account).where(eq(schema.account.userId, id));

      // Finally, delete the user
      await tx.delete(schema.user).where(eq(schema.user.id, id));
      // Other plugins clean up (on-call rotations, preferences). Recorded with
      // the deletion, so it is not lost if this instance stops right after.
      await context.emitHook({
        hook: coreHooks.userDeleted,
        payload: { userId: id },
        tx,
      });
      return browserSessionIds;
    });
    // A browser of the deleted user still holds a signed copy of its session,
    // and the shared cache their roles: end both now, not when they expire.
    await authCache.markSessionsRevoked(revokedSessionIds);
    await authCache.invalidateUserRoles(id);
  });

  const getRoles = os.getRoles.handler(async () => {
    const records = await roleRepository.listRoles();
    const registry = getCapabilities();
    const allRuleIds = accessRuleRegistry.getAccessRules().map((rule) => rule.id);
    return records.map((record) =>
      describeRole({ record, registry, allRuleIds }),
    );
  });

  const getCapabilitiesHandler = os.getCapabilities.handler(async () =>
    buildCapabilityCatalog({ registry: getCapabilities() }),
  );

  const previewRoleChange = os.previewRoleChange.handler(async ({ input }) =>
    previewRoleChangeFor({
      input,
      repository: roleRepository,
      registry: getCapabilities(),
      accessRules: accessRuleRegistry.getAccessRules(),
    }),
  );

  const getAccessRules = os.getAccessRules.handler(async () => {
    // Return only currently active access rules (registered by loaded plugins)
    return accessRuleRegistry.getAccessRules();
  });

  /**
   * Keep the "admin removed this public default" markers in step with what the
   * Anonymous role holds: a public default it no longer grants is marked
   * disabled (so the boot sync does not re-add it), one it holds again is
   * unmarked.
   */
  const syncPublicDefaultMarkers = async ({
    effectiveRules,
  }: {
    effectiveRules: readonly string[];
  }): Promise<void> => {
    const held = new Set(effectiveRules);
    const publicDefaultIds = accessRuleRegistry
      .getAccessRules()
      .filter((rule) => rule.isPublic)
      .map((rule) => rule.id);
    for (const ruleId of publicDefaultIds.filter((id) => !held.has(id))) {
      await internalDb
        .insert(schema.disabledPublicDefaultAccessRule)
        .values({ accessRuleId: ruleId, disabledAt: new Date() })
        .onConflictDoNothing();
    }
    for (const ruleId of publicDefaultIds.filter((id) => held.has(id))) {
      await internalDb
        .delete(schema.disabledPublicDefaultAccessRule)
        .where(eq(schema.disabledPublicDefaultAccessRule.accessRuleId, ruleId));
    }
  };

  const createRoleFromDraft = async ({
    name,
    description,
    draft,
    caller,
  }: {
    name: string;
    description?: string;
    draft: RoleDefinitionDraft;
    caller: AuthUser | undefined;
  }): Promise<string> => {
    const registry = getCapabilities();
    assertValidDraft({
      issues: validateDefinitionDraft({
        kind: "custom",
        draft,
        registry,
        accessRules: accessRuleRegistry.getAccessRules(),
        current: undefined,
      }),
    });
    // Escalation guard: a role manager cannot mint a role carrying access they
    // do not hold themselves.
    assertCallerMayGrant({
      caller,
      before: { basePreset: "none", added: [], removed: [], extraRules: [] },
      after: draft,
      registry,
    });
    const id = crypto.randomUUID();
    // The store owns the write (+ any cache invalidation). A brand-new role
    // cannot be cached yet, so createRole needs no invalidation.
    await roleMembershipStore.createRole({
      id,
      name,
      description: description || undefined,
      definition: toDefinitionWrite({ draft, registry }),
    });
    return id;
  };

  /**
   * Update a custom (or the Anonymous) role. `draft` undefined leaves the
   * definition untouched (name/description only).
   */
  const updateRoleFromDraft = async ({
    id,
    name,
    description,
    nextDraft,
    caller,
  }: {
    id: string;
    name?: string;
    description?: string;
    /** Computes the new definition from the stored one (omitted = unchanged). */
    nextDraft: (current: RoleDefinitionDraft) => RoleDefinitionDraft | undefined;
    caller: AuthUser | undefined;
  }): Promise<void> => {
    const record = await roleRepository.getRole({ roleId: id });
    if (!record) {
      throw notFound({ what: "Role", id: id });
    }
    const kind = roleKindOf({ roleId: id });
    if (kind === "preset") {
      // Presets are built in: contents are computed live from the registry.
      // Name and description stay as they are too.
      throw new ORPCError("FORBIDDEN", {
        message:
          "Preset roles (Admin, Viewer, Responder, Editor) are built in and cannot be changed. Create a custom role that starts from the preset.",
      });
    }

    const registry = getCapabilities();
    const current = draftOfRecord({ record });
    const requested = nextDraft(current);
    let definition: ReturnType<typeof toDefinitionWrite> | undefined;
    let effectiveAfter: string[] | undefined;

    if (requested) {
      const changed =
        JSON.stringify(toDefinitionWrite({ draft: requested, registry })) !==
        JSON.stringify(toDefinitionWrite({ draft: current, registry }));
      if (changed && callerHoldsRoleWithoutWildcard({ caller, roleId: id })) {
        // Prevent self-elevation: a non-admin cannot change a role they hold.
        throw new ORPCError("FORBIDDEN", {
          message: "You cannot change the access of a role you currently have.",
        });
      } else if (changed) {
        assertValidDraft({
          issues: validateDefinitionDraft({
            kind: kind === "anonymous" ? "anonymous" : "custom",
            draft: requested,
            registry,
            accessRules: accessRuleRegistry.getAccessRules(),
            current,
          }),
        });
        // Delegation guard: a non-`*` role manager may only ADD access they
        // hold themselves. Access already on the role is left alone (so
        // renaming a role, or removing access, keeps working for delegates).
        assertCallerMayGrant({
          caller,
          before: current,
          after: requested,
          registry,
        });
        definition = toDefinitionWrite({ draft: requested, registry });
        effectiveAfter = rulesOfDraft({
          draft: requested,
          registry,
        });
      }
    }

    if (kind === "anonymous" && effectiveAfter) {
      await syncPublicDefaultMarkers({ effectiveRules: effectiveAfter });
    }

    // Persist via the store, which owns the write + shared-cache invalidation
    // (including the separate anonymous-role entry).
    await roleMembershipStore.updateRole({
      roleId: id,
      name,
      description,
      definition,
    });
  };

  const createCustomRole = os.createCustomRole.handler(
    async ({ input, context }) => {
      const id = await createRoleFromDraft({
        name: input.name,
        description: input.description,
        draft: {
          basePreset: input.basePreset,
          added: input.addedCapabilities,
          removed: input.removedCapabilities,
          extraRules: input.extraRules,
        },
        caller: context.user,
      });
      return { id };
    },
  );

  const updateCustomRole = os.updateCustomRole.handler(
    async ({ input, context }) => {
      const touchesDefinition =
        input.basePreset !== undefined ||
        input.addedCapabilities !== undefined ||
        input.removedCapabilities !== undefined ||
        input.extraRules !== undefined;
      await updateRoleFromDraft({
        id: input.id,
        name: input.name,
        description: input.description,
        caller: context.user,
        nextDraft: (current) =>
          touchesDefinition
            ? mergeDraft({
                current,
                input: {
                  basePreset: input.basePreset,
                  addedCapabilities: input.addedCapabilities,
                  removedCapabilities: input.removedCapabilities,
                  extraRules: input.extraRules,
                },
              })
            : undefined,
      });
    },
  );

  const deleteRole = os.deleteRole.handler(async ({ input: { id }, context }) => {
    // Security check: prevent users from deleting their own roles (access
    // elevation / self-lockout). A platform admin (wildcard `*`) is exempt -
    // they hold every rule regardless of role membership, and blocking this
    // would stop them managing roles they were automatically added to. System
    // roles remain undeletable via the `isSystem` check below.
    const userRoles = isRealUser(context.user) ? context.user.roles || [] : [];
    const isWildcardAdmin =
      isRealUser(context.user) &&
      (context.user.accessRules || []).includes("*");
    if (userRoles.includes(id) && !isWildcardAdmin) {
      throw new ORPCError("FORBIDDEN", {
        message: "Cannot delete a role that you currently have",
      });
    }

    // Check if role is a system role
    const existingRole = await internalDb
      .select()
      .from(schema.role)
      .where(eq(schema.role.id, id));

    if (existingRole.length === 0) {
      throw notFound({ what: "Role", id: id });
    }

    if (existingRole[0].isSystem) {
      throw new ORPCError("FORBIDDEN", {
        message: "Cannot delete system role",
      });
    }

    // The store deletes the role + its rule mappings + its user memberships in
    // one transaction, then busts both caches (role -> rules for this role, and
    // the whole user -> roles cache, since the cascade changed many users).
    await roleMembershipStore.deleteRole({ roleId: id });
  });

  const updateUserRoles = os.updateUserRoles.handler(
    async ({ input, context }) => {
      const { userId, roles } = input;

      const currentUserId = isRealUser(context.user)
        ? context.user.id
        : undefined;
      if (userId === currentUserId) {
        throw new ORPCError("FORBIDDEN", {
          message: "You cannot change your own roles. Ask another administrator.",
        });
      }

      // Prevent assignment of the "anonymous" role - it's reserved for unauthenticated users
      if (roles.includes(ANONYMOUS_ROLE_ID)) {
        throw new ORPCError("BAD_REQUEST", {
          message: "The 'anonymous' role cannot be assigned to users",
        });
      }

      // Delegation guard (skipped for `*` admins and services): a delegated
      // user manager may only ADD roles whose rules they hold themselves, and
      // may never strip the admin role from an administrator.
      if (!isWildcardOrService(context.user)) {
        const currentRows = await internalDb
          .select({ roleId: schema.userRole.roleId })
          .from(schema.userRole)
          .where(eq(schema.userRole.userId, userId));
        const currentRoleIds = currentRows.map((r) => r.roleId);
        assertMayRemoveRoles({
          caller: context.user,
          currentRoleIds,
          nextRoleIds: roles,
        });
        const addedRoleIds = roles.filter((r) => !currentRoleIds.includes(r));
        assertCallerHoldsRules({
          caller: context.user,
          rules: await resolveRoleRules(addedRoleIds),
          action: "assign these roles",
        });
      }

      // The store refuses to demote the last administrator, under a lock held
      // for the whole replacement.
      // The store replaces the user's roles and busts the cached user -> roles
      // entry.
      await roleMembershipStore.setUserRoles({ userId, roleIds: roles });
    },
  );

  const getStrategies = os.getStrategies.handler(async () => {
    const registeredStrategies = sortStrategies({
      strategies: strategyRegistry.list(),
    });
    const baseUrl = strategySetupBaseUrl();
    const userCounts = await countAccountsByProvider();

    return Promise.all(
      registeredStrategies.map(async (strategy) => {
        // Get redacted config from ConfigService
        const config = await configService.getRedacted({
          id: strategy.id,
          config: strategy.config,
        });

        const stored = await configService.get({
          id: strategy.id,
          config: strategy.config,
        });
        const storedSecretFields = storedSecretFieldsOf({
          schema: strategy.config.schema,
          data: stored as Record<string, unknown> | undefined,
        });

        // Convert Zod schema to JSON Schema with automatic secret metadata
        const jsonSchema = toJsonSchema(strategy.config.schema);

        const enabled = await getStrategyEnabled({ strategy, configService });
        const { setupUrls, adminInstructions } = resolveStrategySetup({
          setup: await strategy.setup?.({ baseUrl }),
          staticInstructions: strategy.adminInstructions,
        });

        return {
          ...strategyMeta({ strategy }),
          kind: strategy.kind,
          enabled,
          configured: isStrategyConfigured({ strategy, stored }),
          configVersion: strategy.config.version,
          configSchema: jsonSchema,
          config,
          storedSecretFields,
          adminInstructions,
          userCount: userCounts.get(strategy.id) ?? 0,
          setupUrls,
          testable: strategy.testConnection !== undefined,
        };
      }),
    );
  });

  /**
   * Accounts per sign-in method in ONE grouped query (no per-strategy
   * round-trip). An account row's provider id is the strategy id.
   */
  const countAccountsByProvider = async (): Promise<Map<string, number>> => {
    const rows = await internalDb
      .select({
        providerId: schema.account.providerId,
        total: count(),
      })
      .from(schema.account)
      .groupBy(schema.account.providerId);
    return new Map(rows.map((row) => [row.providerId, Number(row.total)]));
  };

  const testStrategy = os.testStrategy.handler(async ({ input }) => {
    const { id, config } = input;
    const strategy = strategyRegistry.get({ id });
    if (!strategy) {
      throw notFound({ what: "Strategy", id });
    }
    if (!strategy.testConnection) {
      throw new ORPCError("BAD_REQUEST", {
        message: `The ${resolveText(strategy.label)} sign-in method has no connection test.`,
      });
    }
    const stored = (await configService.get({
      id: strategy.id,
      config: strategy.config,
    })) as Record<string, unknown> | undefined;
    if (config) {
      await assertSecretsStayWithDestination({ strategy, stored, incoming: config });
    }
    return runStrategyTest({ strategy, draft: config, stored });
  });

  const updateStrategy = os.updateStrategy.handler(async ({ input, context }) => {
    const { id, enabled, config } = input;
    const strategy = strategyRegistry.get({ id });

    if (!strategy) {
      throw notFound({ what: "Strategy", id: id });
    }

    // A stored row that cannot be read (after a changed encryption key) counts
    // as no configuration, so an administrator can still replace it.
    let storedIsReadable = true;
    if (config) {
      let stored: Record<string, unknown> | undefined;
      try {
        stored = (await configService.get({
          id: strategy.id,
          config: strategy.config,
        })) as Record<string, unknown> | undefined;
      } catch (error) {
        storedIsReadable = false;
        logger.error(
          `Sign-in method ${strategy.id}: the stored settings cannot be read and are replaced as a whole: ${extractErrorMessage(error)}`,
        );
      }
      assertMayConfigureStrategy({
        caller: context.user,
        strategy,
        stored,
        incoming: config,
      });
      await assertSecretsStayWithDestination({ strategy, stored, incoming: config });
    }

    // Lockout guard: turning a strategy off must leave at least one platform
    // admin with a connected account on a strategy that stays enabled.
    if (!enabled && (await getStrategyEnabled({ strategy, configService }))) {
      const enabledAfter = new Set<string>();
      for (const s of strategyRegistry.list()) {
        if (s.id !== id && (await getStrategyEnabled({ strategy: s, configService }))) {
          enabledAfter.add(s.id);
        }
      }
      const verdict = checkSignInLockout({
        admins: await loadAdminSignInMethods(),
        enabledStrategyIdsAfter: enabledAfter,
      });
      if (!verdict.ok) {
        throw new ORPCError("PRECONDITION_FAILED", { message: verdict.message });
      }
    }

    // Save strategy configuration (if provided)
    if (config) {
      await configService.set({
        id: id,
        config: strategy.config,
        data: config,
        // Nobody can tell where an unreadable secret was meant to go, so none
        // is carried over: it has to be entered again.
        complete: !storedIsReadable,
      });
    }

    // Save enabled state separately in meta config
    await setStrategyEnabled({ strategyId: id, enabled, configService });

    // Let the strategy drop what it built from the old config (a pool, a
    // metadata cache). A failing hook must not fail the save.
    try {
      await strategy.onConfigChanged?.({
        config: (await configService.get({
          id: strategy.id,
          config: strategy.config,
        })) as never,
        enabled,
      });
    } catch (error) {
      logger.error(
        `Sign-in method ${strategy.id}: onConfigChanged failed: ${extractErrorMessage(error)}`,
      );
    }

    // Trigger auth reload
    await reloadAuthFn();

    return { success: true };
  });

  const reloadAuth = os.reloadAuth.handler(async () => {
    await reloadAuthFn();
    return { success: true };
  });

  const getRegistrationStatus = os.getRegistrationStatus.handler(async () => {
    const allowRegistration = await isRegistrationAllowed(settings);
    return { allowRegistration };
  });

  // `getRegistrationSettings` / `setRegistrationStatus` and
  // `getMcpOAuthSettings` / `setMcpOAuthSettings` are served by the platform
  // (`env.registerSettings`); the reads below are derived views of them.

  const getMcpWriteToolsPolicy = os.getMcpWriteToolsPolicy.handler(async () => {
    const { writeTools } = await settings.get(mcpOAuthSettings);
    return { writeTools };
  });

  const getMcpConnectionInfo = os.getMcpConnectionInfo.handler(async () => {
    const { enabled, writeTools } = await settings.get(mcpOAuthSettings);
    return { enabled, writeToolsCeiling: writeTools };
  });

  // ==========================================================================
  // ONBOARDING ENDPOINTS
  // ==========================================================================

  const validateResetToken = os.validateResetToken.handler(
    async ({ input }) => {
      const [record] = await internalDb
        .select({ expiresAt: schema.verification.expiresAt })
        .from(schema.verification)
        .where(
          eq(schema.verification.identifier, `reset-password:${input.token}`),
        )
        .limit(1);

      if (!record) {
        return { valid: false, reason: "invalid" as const };
      }
      if (record.expiresAt.getTime() <= Date.now()) {
        return { valid: false, reason: "expired" as const };
      }
      return { valid: true };
    },
  );

  const getOnboardingStatus = os.getOnboardingStatus.handler(async () => {
    // Check if any users exist in the database
    const users = await internalDb
      .select({ id: schema.user.id })
      .from(schema.user)
      .limit(1);
    return { needsOnboarding: users.length === 0 };
  });

  const completeOnboarding = os.completeOnboarding.handler(
    async ({ input }) => {
      const { name, email, password } = input;

      // Validate password against platform's password schema BEFORE taking the
      // onboarding lock so a bad password fails fast without serializing.
      const passwordValidation = passwordSchema.safeParse(password);
      if (!passwordValidation.success) {
        throw new ORPCError("BAD_REQUEST", {
          message: passwordValidation.error.issues
            .map((issue) => issue.message)
            .join(", "),
        });
      }

      // Hash outside the transaction (it is slow; nothing depends on the lock).
      const userId = crypto.randomUUID();
      const accountEntryId = crypto.randomUUID();
      const hashedPassword = await hashPassword(password);
      const now = new Date();

      await internalDb.transaction(async (tx) => {
        // TOCTOU guard: take a transaction-scoped advisory lock so two
        // concurrent first-run calls cannot both pass the "no users" check and
        // both create an admin. The lock serializes onboarding attempts; it is
        // released automatically when the transaction ends. The `existingUsers`
        // re-check now runs INSIDE the locked transaction, so the second caller
        // observes the first caller's committed admin and is rejected. The lock
        // key is an arbitrary fixed constant scoped to onboarding.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(4242042)`);

        // Security check: only allow if no users exist (re-checked under lock).
        const existingUsers = await tx
          .select({ id: schema.user.id })
          .from(schema.user)
          .limit(1);

        if (existingUsers.length > 0) {
          throw new ORPCError("FORBIDDEN", {
            message: "Checkstack is already set up. Sign in to continue.",
          });
        }

        // Create user
        await tx.insert(schema.user).values({
          id: userId,
          email,
          name,
          emailVerified: true,
          createdAt: now,
          updatedAt: now,
        });

        // Create credential account
        await tx.insert(schema.account).values({
          id: accountEntryId,
          issuer: legacyLocalAccountIssuer(PASSWORD_ACCOUNT_PROVIDER_ID),
          accountId: userId,
          providerId: PASSWORD_ACCOUNT_PROVIDER_ID,
          userId,
          password: hashedPassword,
          createdAt: now,
          updatedAt: now,
        });

        // Assign admin role (via the store; a just-created user cannot be
        // cached yet, so no invalidation).
        await roleMembershipStore.grantInitialRoles({
          runner: tx,
          userId,
          roleIds: [ADMIN_ROLE_ID],
        });
      });

      return { success: true };
    },
  );

  // ==========================================================================
  // USER PROFILE ENDPOINTS
  // ==========================================================================

  const getCurrentUserProfile = os.getCurrentUserProfile.handler(
    async ({ context }) => {
      const user = context.user;
      if (!isRealUser(user)) {
        throw new ORPCError("UNAUTHORIZED", {
          message: "Not authenticated",
        });
      }

      // Get user data
      const users = await internalDb
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, user.id))
        .limit(1);

      if (users.length === 0) {
        throw notFound({ what: "User" });
      }

      // Check if user has a credential account
      const accounts = await internalDb
        .select()
        .from(schema.account)
        .where(
          and(
            eq(schema.account.userId, user.id),
            eq(schema.account.providerId, PASSWORD_ACCOUNT_PROVIDER_ID),
          ),
        )
        .limit(1);

      return {
        id: users[0].id,
        name: users[0].name,
        email: users[0].email,
        hasCredentialAccount: accounts.length > 0,
        emailVerified: users[0].emailVerified,
        emailIsPlaceholder: isPlaceholderEmail({ email: users[0].email }),
      };
    },
  );

  const updateCurrentUser = os.updateCurrentUser.handler(
    async ({ input, context }) => {
      const user = context.user;
      if (!isRealUser(user)) {
        throw new ORPCError("UNAUTHORIZED", {
          message: "Not authenticated",
        });
      }

      const { name, email } = input;

      // If email is being updated, check if user has a credential account
      if (email !== undefined) {
        const accounts = await internalDb
          .select()
          .from(schema.account)
          .where(
            and(
              eq(schema.account.userId, user.id),
              eq(schema.account.providerId, PASSWORD_ACCOUNT_PROVIDER_ID),
            ),
          )
          .limit(1);

        if (accounts.length === 0) {
          throw new ORPCError("FORBIDDEN", {
            message: "Email can only be updated for credential-based accounts.",
          });
        }

        // Check email uniqueness (regardless of case, like the unique index)
        const existingUsers = await internalDb
          .select({ id: schema.user.id })
          .from(schema.user)
          .where(emailEqualsIgnoringCase(email))
          .limit(1);

        if (existingUsers.length > 0 && existingUsers[0].id !== user.id) {
          throw new ORPCError("CONFLICT", {
            message: "A user with this email already exists.",
          });
        }
      }

      // Build update object
      const updates: {
        name?: string;
        email?: string;
        emailVerified?: boolean;
        updatedAt: Date;
      } = {
        updatedAt: new Date(),
      };
      if (name !== undefined) updates.name = name;
      if (email !== undefined) {
        updates.email = email;
        // A changed address has not been verified by anyone: never carry the
        // old address's verified flag over to the new one. Compare against the
        // stored address (the session copy may be cookie-cached).
        const [currentRow] = await internalDb
          .select({ email: schema.user.email })
          .from(schema.user)
          .where(eq(schema.user.id, user.id))
          .limit(1);
        if (currentRow?.email !== email) updates.emailVerified = false;
      }

      await internalDb
        .update(schema.user)
        .set(updates)
        .where(eq(schema.user.id, user.id));

      // Better Auth 1.7 keeps credential account identity stable on user.id;
      // changing the mutable email must not change the account key.
    },
  );

  const getAnonymousAccessRules = os.getAnonymousAccessRules.handler(async () =>
    loadAnonymousAccessRules(),
  );

  /**
   * Role ids the 1.0 conversion replaced. The uncustomized "users" role is
   * removed in favor of Viewer; a customized one is kept and replaces nothing.
   */
  const loadReplacedRoles = async (): Promise<
    { fromRoleId: string; toRoleId: string }[]
  > => {
    const [marker] = await internalDb
      .select({ key: schema.accessModelMigration.key })
      .from(schema.accessModelMigration)
      .where(eq(schema.accessModelMigration.key, ROLE_MODEL_CONVERSION_KEY))
      .limit(1);
    if (!marker) return [];
    const stillExists = await roleRepository.getRole({
      roleId: LEGACY_USERS_ROLE_ID,
    });
    return stillExists
      ? []
      : [{ fromRoleId: LEGACY_USERS_ROLE_ID, toRoleId: DEFAULT_ROLE_ID }];
  };

  const getReplacedRoles = os.getReplacedRoles.handler(async () =>
    loadReplacedRoles(),
  );

  const listUserIdentityFacts = os.listUserIdentityFacts.handler(
    async ({ input }) => {
      const { providerId, userIds, afterId, limit } = input;
      const conditions = [
        ...(userIds ? [inArray(schema.user.id, userIds)] : []),
        ...(afterId ? [sql`${schema.user.id} > ${afterId}`] : []),
      ];
      const rows = await internalDb
        .select({
          id: schema.user.id,
          name: schema.user.name,
          email: schema.user.email,
          emailVerified: schema.user.emailVerified,
        })
        .from(schema.user)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(schema.user.id)
        .limit(limit + 1);
      const page = rows.slice(0, limit);
      const accountIds = new Map<string, string>();
      if (providerId && page.length > 0) {
        const accounts = await internalDb
          .select({
            userId: schema.account.userId,
            accountId: schema.account.accountId,
          })
          .from(schema.account)
          .where(
            and(
              eq(schema.account.providerId, providerId),
              inArray(
                schema.account.userId,
                page.map((row) => row.id),
              ),
            ),
          );
        for (const account of accounts) {
          accountIds.set(account.userId, account.accountId);
        }
      }
      return {
        users: page.map((row) => {
          const accountId = accountIds.get(row.id);
          return {
            ...row,
            emailIsPlaceholder: isPlaceholderEmail({ email: row.email }),
            ...(accountId === undefined ? {} : { accountId }),
          };
        }),
        ...(rows.length > limit
          ? { nextAfterId: page.at(-1)?.id }
          : {}),
      };
    },
  );

  /**
   * Which of `userIds` hold `accessRule` through their roles (team grants do
   * not count). Shared by `filterUsersByAccessRule` and the team-manager vouch.
   */
  const usersHoldingRule = async ({
    userIds,
    accessRule,
  }: {
    userIds: string[];
    accessRule: string;
  }): Promise<string[]> => {
      if (userIds.length === 0) return [];

      // One query for the users' role ids, then the roles' effective rules
      // (presets and capability-based roles resolve against the registry; the
      // level implication applies exactly as in the RPC middleware).
      const memberships = await internalDb
        .select({
          userId: schema.userRole.userId,
          roleId: schema.userRole.roleId,
        })
        .from(schema.userRole)
        .where(inArray(schema.userRole.userId, userIds));
      const rulesByRole = await loadEffectiveRoleRules({
        runner: internalDb,
        roleIds: [...new Set(memberships.map((m) => m.roleId))],
        registry: getCapabilities(),
      });
      const allowed = new Set<string>();
      for (const membership of memberships) {
        const granted = rulesByRole.get(membership.roleId) ?? [];
        if (isRuleGranted({ granted, rule: accessRule })) {
          allowed.add(membership.userId);
        }
      }
      return [...allowed];
  };

  const filterUsersByAccessRule = os.filterUsersByAccessRule.handler(
    async ({ input: { userIds, accessRule, resourceId } }) => {
      const holders = await usersHoldingRule({ userIds, accessRule });
      if (resourceId === undefined || userIds.length === 0) return holders;
      const rule = parseRuleId({ ruleId: accessRule });
      if (!rule) {
        throw new ORPCError("BAD_REQUEST", {
          message: `"${accessRule}" names no resource type, so it cannot be checked for one object.`,
        });
      }
      const memberships = await internalDb
        .select({
          userId: schema.userTeam.userId,
          teamId: schema.userTeam.teamId,
        })
        .from(schema.userTeam)
        .where(inArray(schema.userTeam.userId, userIds));
      const teamIdsByUser = new Map<string, string[]>();
      for (const { userId, teamId } of memberships) {
        teamIdsByUser.set(userId, [...(teamIdsByUser.get(userId) ?? []), teamId]);
      }
      const { tuples, inherited } = await tupleStore.decisionFacts({
        objectType: rule.objectType,
        objectId: resourceId,
        userTeamIds: [...new Set(memberships.map(({ teamId }) => teamId))],
      });
      return usersWithObjectAccess({
        userIds,
        globalHolders: new Set(holders),
        teamIdsByUser,
        tuples,
        inherited,
        action: rule.action,
      });
    },
  );

  const listUsersWithAccessRule = os.listUsersWithAccessRule.handler(
    async ({ input }) => {
      const roles = await internalDb.select({ id: schema.role.id }).from(schema.role);
      const rulesByRole = await loadEffectiveRoleRules({
        runner: internalDb,
        roleIds: roles.map((role) => role.id),
        registry: getCapabilities(),
      });
      const grantingRoles = roles
        .map((role) => role.id)
        .filter((roleId) =>
          isRuleGranted({ granted: rulesByRole.get(roleId) ?? [], rule: input.accessRule }),
        );
      if (grantingRoles.length === 0) return [];
      const rows = await internalDb
        .selectDistinct({ userId: schema.userRole.userId })
        .from(schema.userRole)
        .where(inArray(schema.userRole.roleId, grantingRoles))
        .orderBy(schema.userRole.userId)
        .limit(input.limit);
      return rows.map((row) => row.userId);
    },
  );

  const hasPeopleFromBeforeAccessModel = os.hasPeopleFromBeforeAccessModel.handler(() =>
    roleMembershipStore.hasPeopleFromBefore({ markerKey: ROLE_MODEL_CONVERSION_KEY }),
  );

  // ==========================================================================
  // SERVICE-TO-SERVICE ENDPOINTS (for external auth providers like LDAP)
  // ==========================================================================

  const getUserById = os.getUserById.handler(async ({ input, context }) => {
    // Notification asks for the recipient before every external delivery: a
    // disabled account is nobody to it. Others still need the name.
    const forDelivery = callerPluginIdOf(context.user) === "notification";
    const users = await internalDb
      .select({
        id: schema.user.id,
        email: schema.user.email,
        name: schema.user.name,
      })
      .from(schema.user)
      .where(
        and(
          eq(schema.user.id, input.userId),
          forDelivery ? isNull(schema.user.disabledAt) : undefined,
        ),
      )
      .limit(1);

    return users.length > 0 ? users[0] : undefined;
  });

  const findUserByEmail = os.findUserByEmail.handler(async ({ input }) => {
    const users = await internalDb
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(emailEqualsIgnoringCase(input.email))
      .limit(1);

    return users.length > 0 ? { id: users[0].id } : undefined;
  });

  /**
   * "Update users whenever they sign in": the address the directory asserts
   * replaces the stored one, unless another account already has it. A new
   * address starts unverified and is then verified by this same assertion.
   */
  const takeOverDirectoryEmail = async ({
    userId,
    email,
    logger: log,
  }: {
    userId: string;
    email: string;
    logger: { warn: (message: string) => void };
  }): Promise<void> => {
    const [current] = await internalDb
      .select({ email: schema.user.email })
      .from(schema.user)
      .where(eq(schema.user.id, userId))
      .limit(1);
    if (!current || current.email === email) return;
    const [holder] = await internalDb
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(emailEqualsIgnoringCase(email))
      .limit(1);
    if (holder && holder.id !== userId) {
      log.warn(
        `The directory gives user ${userId} an email address another account already has; the old address is kept.`,
      );
      return;
    }
    await internalDb
      .update(schema.user)
      .set({ email, emailVerified: false, updatedAt: new Date() })
      .where(eq(schema.user.id, userId));
    await refreshEmailVerified({
      runner: internalDb,
      userId,
      assertedEmail: email,
      emailIsPlaceholder: false,
    });
  };

  const upsertExternalUser = os.upsertExternalUser.handler(
    async ({ input, context }) => {
      const {
        email,
        name,
        providerId,
        accountId,
        password,
        autoUpdateUser,
        syncRoles,
        managedRoleIds,
        linkIntent,
        emailIsPlaceholder,
        previousAccountIds,
        createIfMissing,
      } = input;

      // The identity is recorded under the caller's OWN strategy: a plugin
      // cannot write accounts for another sign-in method (the password
      // accounts, or another provider's).
      const callerPluginId = callerPluginIdOf(context.user);
      const ownStrategy = strategyRegistry
        .ownedBy({ pluginId: callerPluginId })
        .find((s) => s.id === providerId);
      if (ownStrategy?.kind !== "external") {
        throw new ORPCError("FORBIDDEN", {
          message: `Plugin ${callerPluginId} has no external sign-in strategy "${providerId}".`,
        });
      }

      // Account linking is decided in ONE place (account-linking-store +
      // the pure decideExternalLogin): never by email alone.
      const outcome = await applyExternalLogin({
        db: internalDb,
        providerId,
        accountId,
        email,
        name,
        password,
        issuer: legacyLocalAccountIssuer(providerId),
        linkIntent,
        emailIsPlaceholder: emailIsPlaceholder ?? false,
        previousAccountIds,
        createIfMissing: createIfMissing ?? true,
        isRegistrationAllowed: () => isRegistrationAllowed(settings),
      });

      if (outcome.kind === "no-account") {
        throw new ORPCError("FORBIDDEN", {
          message:
            "You have no account here yet. Ask an administrator to add you.",
        });
      }
      if (outcome.kind === "registration-disabled") {
        throw new ORPCError("FORBIDDEN", {
          message: "Registration is disabled. Please contact an administrator.",
        });
      }
      if (outcome.kind === "link-request") {
        context.logger.warn(
          `Refused to link ${providerId} sign-in to an existing user by email; link request ${outcome.requestId} (${outcome.status}).`,
        );
        // A pending request hands the browser a flow so the owner can
        // approve with a code; a denied one stays a plain refusal.
        if (outcome.linkFlowToken) {
          return {
            outcome: "link-pending" as const,
            linkFlowToken: outcome.linkFlowToken,
          };
        }
        throw new ORPCError("FORBIDDEN", {
          message: LINK_REQUEST_PENDING_MESSAGE,
        });
      }
      if (outcome.kind === "refused") {
        throw new ORPCError("FORBIDDEN", {
          message:
            outcome.reason === "intent-invalid"
              ? LINK_INTENT_INVALID_MESSAGE
              : IDENTITY_OWNED_BY_OTHER_USER_MESSAGE,
        });
      }

      const { userId, created, linked } = outcome;
      await authCache.markSessionsRevoked(outcome.revokedSessionIds);
      // The directory proved who this is, but it cannot enable the account:
      // nothing is synced and no session follows.
      if (await isUserDisabled({ runner: internalDb, userId })) {
        throw new ORPCError("FORBIDDEN", { message: DISABLED_ACCOUNT_MESSAGE });
      }
      if (created) {
        context.logger.info(`Created new user from ${providerId}: ${email}`);
      } else if (linked) {
        context.logger.info(`Linked ${providerId} sign-in to user ${userId}`);
      }
      // A Connect only adds a sign-in method to the signed-in user: it never
      // renames them and never applies the directory's group-to-role mapping
      // (a Connect must not be a way to collect roles).
      if (linkIntent) {
        return { outcome: "signed-in" as const, userId, created, linked };
      }
      if (!created && autoUpdateUser) {
        await internalDb
          .update(schema.user)
          .set({ name, updatedAt: new Date() })
          .where(eq(schema.user.id, userId));
        if (!(emailIsPlaceholder ?? false)) {
          await takeOverDirectoryEmail({ userId, email, logger: context.logger });
        }
      }

      // Handle role sync if syncRoles is provided
      // Uses managedRoleIds to determine which roles are controlled by directory
      if (syncRoles) {
        // A directory mapping that still names a role the conversion replaced
        // (the old "users" role) means its replacement.
        // Only a mapping that names the old role needs the lookup (this runs on
        // every external login).
        const namesLegacyRole = [
          ...syncRoles,
          ...(managedRoleIds ?? []),
        ].includes(LEGACY_USERS_ROLE_ID);
        const replacedRoles = namesLegacyRole ? await loadReplacedRoles() : [];
        const replacementIds = new Map(
          replacedRoles.map((r) => [r.fromRoleId, r.toRoleId]),
        );
        const remap = (ids: readonly string[]) => [
          ...new Set(ids.map((id) => replacementIds.get(id) ?? id)),
        ];
        const syncRoleList = remap(syncRoles);
        const managedList = managedRoleIds ? remap(managedRoleIds) : undefined;
        const syncRoleSet = new Set(syncRoleList);

        // Validate which sync roles actually exist in the database
        const validSyncRoles =
          syncRoleList.length > 0
            ? await internalDb
                .select({ id: schema.role.id })
                .from(schema.role)
                .where(inArray(schema.role.id, syncRoleList))
            : [];
        const validSyncRoleIds = new Set(validSyncRoles.map((r) => r.id));

        // Get current user roles
        const currentRoles = await internalDb
          .select({ roleId: schema.userRole.roleId })
          .from(schema.userRole)
          .where(eq(schema.userRole.userId, userId));
        const currentRoleIds = new Set(currentRoles.map((r) => r.roleId));

        // Add new roles that user should have
        const rolesToAdd = [...validSyncRoleIds].filter(
          (id) => !currentRoleIds.has(id),
        );

        // Remove roles that are managed but user no longer has in directory:
        // currently has + is managed + NOT in sync roles.
        const rolesToRemove =
          managedList && managedList.length > 0
            ? [...currentRoleIds].filter(
                (id) => managedList.includes(id) && !syncRoleSet.has(id),
              )
            : [];

        if (rolesToAdd.length > 0) {
          context.logger.info(
            `Added ${countLabel({ count: rolesToAdd.length, singular: "role" })} for external user: ${email}`,
          );
        }
        if (rolesToRemove.length > 0) {
          context.logger.info(
            `Removed ${rolesToRemove.length} managed roles for external user: ${email}`,
          );
        }

        // The store applies the add/remove in one transaction and, only when
        // something actually changed (this runs on every external login), busts
        // the cached user -> roles entry.
        // The directory gives this user more authority: nothing done through
        // a password an administrator chose for them may carry it (the
        // takeover revokes it all; a no-op outside the bootstrap state). It
        // commits together with the roles, so neither happens alone.
        let revokedSessionIds: string[] = [];
        await roleMembershipStore.syncUserRoles({
          userId,
          addRoleIds: rolesToAdd,
          removeRoleIds: rolesToRemove,
          onRolesAdded: async ({ tx }) => {
            const takeover = await takeOverBootstrapAccount({
              runner: tx,
              userId,
              reason: "directory-roles-added",
              // The id the account is stored under, which may differ from
              // the asserted one in letter case.
              keepAccount: { providerId, accountId: outcome.accountId },
            });
            revokedSessionIds = takeover.revokedSessionIds;
          },
        });
        await authCache.markSessionsRevoked(revokedSessionIds);
      }

      return { outcome: "signed-in" as const, userId, created, linked };
    },
  );

  /**
   * Mint a better-auth session for `userId` through the internal trusted-login
   * bridge and return its cookies (one string per cookie).
   */
  const mintSession = async ({
    userId,
    ipAddress,
    userAgent,
  }: {
    userId: string;
    ipAddress: string | null | undefined;
    userAgent: string | null | undefined;
  }): Promise<{ sessionId: string; setCookies: string[] }> => {
    const auth = getBetterAuth();

    if (!auth) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Authentication service not fully initialized.",
      });
    }

    // Construct virtual request to the internal trusted login endpoint
    // This allows better-auth to handle cookie signing and database persistence
    const baseUrl = process.env.BASE_URL;
    if (!baseUrl) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "BASE_URL environment variable is not defined.",
      });
    }

    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "BETTER_AUTH_SECRET environment variable is not defined.",
      });
    }

    const url = new URL(baseUrl);
    const req = new Request(`${url.origin}/api/auth/internal/trusted-login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-checkstack-internal": secret,
        "x-forwarded-for": ipAddress || "",
        // Trusted-proxy mode (CHECKSTACK_TRUSTED_PROXY_HOPS) reads the client
        // IP from this header; the caller already resolved it.
        [CLIENT_IP_HEADER]: ipAddress || "",
        "user-agent": userAgent || "",
        Host: url.host,
      },
      body: JSON.stringify({ userId }),
    });

    const res = await auth.handler(req);

    if (!res.ok) {
      const errorText = await res.text();
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: `Failed to create session via bridge: ${res.status} ${errorText}`,
      });
    }

    // Extract Set-Cookie headers as individual strings (one per cookie)
    // Using getSetCookie() preserves each cookie separately — joining with commas
    // corrupts cookie attributes that contain commas (e.g. Expires dates)
    const setCookies = res.headers.getSetCookie();

    if (setCookies.length === 0) {
      const headers: Record<string, string> = {};
      // eslint-disable-next-line unicorn/no-array-for-each
      res.headers.forEach((value, key) => {
        headers[key] = value;
      });

      logger.error("Authentication bridge did not return session cookies", {
        status: res.status,
        headers,
      });
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Authentication service did not return session cookies.",
      });
    }

    const body = (await res.json()) as { sessionId: string };

    return {
      sessionId: body.sessionId,
      setCookies,
    };
  };

  // A strategy binds a Connect to the browser that carries it: only a request
  // with the live session that minted the intent gets the binding secret
  // `upsertExternalUser` requires.
  const bindLinkIntent = os.bindLinkIntent.handler(async ({ input }) => {
    const requestSessionId = await resolveCurrentSessionId(
      new Headers({ cookie: input.cookieHeader }),
    );
    const result = await bindLinkIntentRow({
      runner: internalDb,
      token: input.token,
      providerId: input.providerId,
      requestSessionId,
    });
    return result.kind === "bound"
      ? { outcome: "bound" as const, binding: result.binding }
      : { outcome: "refused" as const };
  });

  const createSession = os.createSession.handler(async ({ input }) =>
    mintSession({
      userId: input.userId,
      ipAddress: input.ipAddress,
      userAgent: input.userAgent,
    }),
  );

  // ==========================================================================
  // ACCOUNT LINKING & EMAIL VERIFICATION
  // ==========================================================================

  /** Platform admins (Admin role holders) and the providers of their accounts. */
  const loadAdminSignInMethods = async (): Promise<
    Array<{ userId: string; providerIds: string[] }>
  > => {
    const rows = await internalDb
      .select({
        userId: schema.userRole.userId,
        providerId: schema.account.providerId,
      })
      .from(schema.userRole)
      .innerJoin(schema.account, eq(schema.account.userId, schema.userRole.userId))
      .innerJoin(schema.user, eq(schema.user.id, schema.userRole.userId))
      .where(
        and(eq(schema.userRole.roleId, ADMIN_ROLE_ID), isNull(schema.user.disabledAt)),
      );
    const byUser = new Map<string, string[]>();
    for (const row of rows) {
      const list = byUser.get(row.userId) ?? [];
      list.push(row.providerId);
      byUser.set(row.userId, list);
    }
    return [...byUser].map(([userId, providerIds]) => ({ userId, providerIds }));
  };

  const listMySignInMethods = os.listMySignInMethods.handler(
    async ({ context }) => {
      const user = requireRealUser(context.user);
      const rows = await internalDb
        .select({
          providerId: schema.account.providerId,
          createdAt: schema.account.createdAt,
        })
        .from(schema.account)
        .where(eq(schema.account.userId, user.id));
      return {
        methods: rows.map((r) => ({
          providerId: r.providerId,
          linkedAt: r.createdAt,
        })),
      };
    },
  );

  const createLinkIntent = os.createLinkIntent.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const strategy = strategyRegistry.get({ id: input.providerId });
      if (!strategy || !strategySupportsConnect({ strategy })) {
        throw new ORPCError("BAD_REQUEST", {
          message: "This sign-in method cannot be connected.",
        });
      }
      if (!(await getStrategyEnabled({ strategy, configService }))) {
        throw new ORPCError("BAD_REQUEST", {
          message: "This sign-in method is not enabled.",
        });
      }
      // A session of an account still on its administrator-set password may
      // be whoever knew that password: it cannot attach an identity that
      // would survive the real person's takeover.
      if (await hasAdminSetPassword({ runner: internalDb, userId: user.id })) {
        throw new ORPCError("FORBIDDEN", {
          message: BOOTSTRAP_CONNECT_REFUSED_MESSAGE,
        });
      }
      // Bound to the browser session that starts the Connect: a token or an
      // API key cannot start one.
      const sessionId = await resolveCurrentSessionId(context.requestHeaders);
      if (!sessionId) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Connecting a sign-in method needs a browser session.",
        });
      }
      return createLinkIntentRow({
        db: internalDb,
        userId: user.id,
        sessionId,
        providerId: strategy.id,
      });
    },
  );

  /**
   * Delegation guard for link approval and email vouching: whether the caller
   * may let someone act as `userId` (see `mayActAsUser`).
   */
  const mayCallerActAsUser = async ({
    caller,
    userId,
  }: {
    caller: AuthUser | undefined;
    userId: string;
  }): Promise<boolean> => {
    if (isWildcardOrService(caller)) return true;
    if (!caller || caller.type === "service") return false;
    const roleRows = await internalDb
      .select({ roleId: schema.userRole.roleId })
      .from(schema.userRole)
      .where(eq(schema.userRole.userId, userId));
    const targetRules = await resolveRoleRules(roleRows.map((r) => r.roleId));
    const [targetTeams, callerTeams] = await Promise.all([
      loadTeamAuthority({ userId }),
      // An application holds no user team membership or management.
      caller.type === "user"
        ? loadTeamAuthority({ userId: caller.id })
        : Promise.resolve(NO_TEAM_AUTHORITY),
    ]);
    return mayActAsUser({ caller, callerTeams, targetRules, targetTeams });
  };

  /** The teams a user is a member of and the teams they manage. */
  async function loadTeamAuthority({
    userId,
  }: {
    userId: string;
  }): Promise<TeamAuthority> {
    const [memberRows, managerRows] = await Promise.all([
      internalDb
        .select({ teamId: schema.userTeam.teamId })
        .from(schema.userTeam)
        .where(eq(schema.userTeam.userId, userId)),
      internalDb
        .select({ teamId: schema.teamManager.teamId })
        .from(schema.teamManager)
        .where(eq(schema.teamManager.userId, userId)),
    ]);
    return {
      memberOf: memberRows.map((r) => r.teamId),
      manages: managerRows.map((r) => r.teamId),
    };
  }

  const markEmailVerified = os.markEmailVerified.handler(
    async ({ input, context }) => {
      const actor = requireRealUser(context.user);
      const forbiddenUserIds = new Set<string>();
      for (const userId of new Set(input.userIds)) {
        if (!(await mayCallerActAsUser({ caller: context.user, userId }))) {
          forbiddenUserIds.add(userId);
        }
      }
      const results = await markEmailsVerified({
        db: internalDb,
        userIds: input.userIds,
        actorId: actor.id,
        forbiddenUserIds,
      });
      const verified = results.filter((r) => r.outcome === "verified");
      if (verified.length > 0) {
        context.logger.info(
          `User ${actor.id} marked ${verified.length} email address(es) verified.`,
        );
      }
      return { results };
    },
  );

  const listAccountLinkRequests = os.listAccountLinkRequests.handler(
    async ({ input }) => ({
      requests: await listLinkRequests({
        db: internalDb,
        status: input?.status,
        limit: input?.limit ?? 200,
        ids: input?.ids,
      }),
    }),
  );

  const decideAccountLinkRequests = os.decideAccountLinkRequests.handler(
    async ({ input, context }) => {
      const actor = requireRealUser(context.user);
      const results = await decideLinkRequests({
        db: internalDb,
        ids: input.ids,
        decision: input.decision,
        actorId: actor.id,
        // Approving lets whoever controls the identity sign in as the target:
        // a delegated user manager may not do that for a user with more
        // access than they hold (an administrator).
        mayApproveForTarget: (targetUserId) =>
          mayCallerActAsUser({ caller: context.user, userId: targetUserId }),
        onSessionsRevoked: (sessionIds) =>
          authCache.markSessionsRevoked(sessionIds),
      });
      context.logger.info(
        `User ${actor.id} decided ${results.length} link request(s): ${input.decision}.`,
      );
      return { results };
    },
  );

  const getIdentityAuditLog = os.getIdentityAuditLog.handler(
    async ({ input }) => ({
      events: await listIdentityAuditEvents({
        db: internalDb,
        limit: input?.limit ?? 100,
      }),
    }),
  );

  const grantApplicationRules = os.grantApplicationRules.handler(
    async ({ input }) => await roleMembershipStore.grantRulesToApplications(input),
  );

  const recordIdentityAuditEvent = os.recordIdentityAuditEvent.handler(
    async ({ input }) => {
      await recordIdentityAudit({
        runner: internalDb,
        actorId: input.actorId,
        action: input.action,
        targetUserId: input.targetUserId,
        details: input.details,
      });
      return { recorded: true };
    },
  );

  // Approve a link request yourself with a code. The browser flow is keyed by
  // the HttpOnly link-flow cookie of the browser that made the sign-in.
  const requireLinkByCode = (): LinkByCodeService => {
    if (!sessionDeps.linkByCode) {
      throw new ORPCError("INTERNAL_SERVER_ERROR", {
        message: "Approving a sign-in with a code is not available.",
      });
    }
    return sessionDeps.linkByCode;
  };

  const getPendingLinkByCode = os.getPendingLinkByCode.handler(
    async ({ context }) =>
      requireLinkByCode().getPending({
        token: linkFlowTokenOf(context.requestHeaders),
      }),
  );

  const sendLinkCode = os.sendLinkCode.handler(async ({ input, context }) => {
    const result = await requireLinkByCode().sendCode({
      token: linkFlowTokenOf(context.requestHeaders),
      channelId: input.channelId,
    });
    if (!result.ok) {
      context.logger.info(`Link code not sent: ${result.reason}.`);
    }
    return result;
  });

  const confirmLinkCode = os.confirmLinkCode.handler(
    async ({ input, context }) => {
      // Signing in sets cookies: refuse before consuming the code when this
      // transport cannot carry them.
      const responseHeaders = context.responseHeaders;
      if (!responseHeaders) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Entering a sign-in code needs a browser request.",
        });
      }
      const result = await requireLinkByCode().confirm({
        token: linkFlowTokenOf(context.requestHeaders),
        code: input.code,
      });
      if (!result.ok) return result;
      const headers = context.requestHeaders;
      const { setCookies } = await mintSession({
        userId: result.userId,
        ipAddress: headers
          ? resolveClientIp({
              headers,
              trustedProxyHops: trustedProxyHopsFromEnv(),
            })
          : undefined,
        userAgent: headers?.get("user-agent"),
      });
      for (const cookie of setCookies) {
        responseHeaders.append("set-cookie", cookie);
      }
      responseHeaders.append(
        "set-cookie",
        clearLinkFlowCookieHeader({
          secure: isSecureBaseUrl({ baseUrl: process.env.BASE_URL }),
        }),
      );
      context.logger.info(
        `User ${result.userId} approved a link request with a code and signed in.`,
      );
      return { ok: true as const };
    },
  );

  const getMyLinkRequest = os.getMyLinkRequest.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const request = await requireLinkByCode().getMyRequest({
        userId: user.id,
        requestId: input.requestId,
      });
      // Another account's request does not exist for this caller.
      if (!request) throw new ORPCError("NOT_FOUND", { message: "Not found" });
      return request;
    },
  );

  const reportLinkRequestNotMe = os.reportLinkRequestNotMe.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const outcome = await requireLinkByCode().reportNotMe({
        userId: user.id,
        requestId: input.requestId,
      });
      if (outcome === "not-found") {
        throw new ORPCError("NOT_FOUND", { message: "Not found" });
      }
      if (outcome === "denied") {
        context.logger.warn(
          `User ${user.id} reported link request ${input.requestId} as not theirs; denied.`,
        );
      }
      return { outcome };
    },
  );

  // ==========================================================================
  // ADMIN USER CREATION (bypasses registration check)
  // ==========================================================================

  const createCredentialUser = os.createCredentialUser.handler(
    async ({ input, context }) => {
      const { email, name, password } = input;

      // Validate password against platform's password schema
      const passwordValidation = passwordSchema.safeParse(password);
      if (!passwordValidation.success) {
        throw new ORPCError("BAD_REQUEST", {
          message: passwordValidation.error.issues
            .map((issue) => issue.message)
            .join(", "),
        });
      }

      // Check if the email and password strategy is installed and enabled
      const passwordStrategy = strategyRegistry.localCredential();
      const credentialEnabled =
        passwordStrategy !== undefined &&
        (await getStrategyEnabled({ strategy: passwordStrategy, configService }));
      if (!credentialEnabled) {
        throw new ORPCError("BAD_REQUEST", {
          message:
            "Credential strategy is not enabled. Enable it in Authentication Settings first.",
        });
      }

      // Check if user already exists (regardless of case, like the unique
      // index: a case variant would let an invite capture the real person's
      // first external sign-in).
      const existingUsers = await internalDb
        .select({ id: schema.user.id })
        .from(schema.user)
        .where(emailEqualsIgnoringCase(email))
        .limit(1);

      if (existingUsers.length > 0) {
        throw new ORPCError("CONFLICT", {
          message: "A user with this email already exists.",
        });
      }

      // Create user directly in database (bypasses registration check)
      const userId = crypto.randomUUID();
      const accountEntryId = crypto.randomUUID();
      const hashedPassword = await hashPassword(password);
      const now = new Date();

      await internalDb.transaction(async (tx) => {
        // Create user
        await tx.insert(schema.user).values({
          id: userId,
          email,
          name,
          emailVerified: true, // Admin-created users are pre-verified
          // The admin vouched for this address: the first external sign-in
          // asserting it may link without an approval (cleared on first
          // sign-in).
          invitedPending: true,
          // The admin chose this password and may know it: the account stays
          // in the bootstrap state (a password change does not end it) until
          // an external identity takes it over or directory sync adds roles,
          // which revokes every credential (`takeOverBootstrapAccount`).
          adminSetPassword: true,
          createdAt: now,
          updatedAt: now,
        });

        // Create credential account
        await tx.insert(schema.account).values({
          id: accountEntryId,
          issuer: legacyLocalAccountIssuer(PASSWORD_ACCOUNT_PROVIDER_ID),
          accountId: userId,
          providerId: PASSWORD_ACCOUNT_PROVIDER_ID,
          userId,
          password: hashedPassword,
          createdAt: now,
          updatedAt: now,
        });

        // Assign the default role (Viewer) to the new user (via the store; a
        // just-created user cannot be cached yet, so no invalidation).
        await roleMembershipStore.grantInitialRoles({
          runner: tx,
          userId,
          roleIds: [DEFAULT_ROLE_ID],
        });
      });

      context.logger.info(
        `Admin created credential user: ${email}`,
      );

      return { userId };
    },
  );

  // ==========================================================================
  // APPLICATION MANAGEMENT
  // External applications (API keys) with RBAC integration
  // ==========================================================================

  /**
   * Throw FORBIDDEN unless the caller holds every access rule the application
   * currently has and is in each of its teams (skipped for `*` admins and services, saving the lookup).
   */
  const assertMayModifyApplication = async ({
    caller,
    applicationId,
  }: {
    caller: AuthUser | undefined;
    applicationId: string;
  }) => {
    if (isWildcardOrService(caller)) return;
    const principal = await resolveApplicationPrincipal(
      applicationId,
      internalDb,
      getCapabilities,
    );
    assertCallerHoldsRules({
      caller,
      rules: principal?.accessRules ?? [],
      action: "modify this application",
    });
    assertCallerInTeamsOf({
      caller,
      applicationTeamIds: principal?.teamIds ?? [],
      action: "modify this application",
    });
  };

  const getApplications = os.getApplications.handler(async () => {
    const apps = await internalDb.select().from(schema.application);
    if (apps.length === 0) return [];

    const appRoles = await internalDb
      .select()
      .from(schema.applicationRole)
      .where(
        inArray(
          schema.applicationRole.applicationId,
          apps.map((a) => a.id),
        ),
      );

    return apps.map((app) => ({
      id: app.id,
      name: app.name,
      description: app.description,
      roles: appRoles
        .filter((ar) => ar.applicationId === app.id)
        .map((ar) => ar.roleId),
      createdById: app.createdById,
      createdAt: app.createdAt,
      lastUsedAt: app.lastUsedAt,
    }));
  });

  const createApplication = os.createApplication.handler(
    async ({ input, context }) => {
      const { name, description } = input;

      const userId = isRealUser(context.user) ? context.user.id : undefined;
      if (!userId) {
        throw new ORPCError("UNAUTHORIZED", {
          message: "User ID required to create application",
        });
      }

      // Default role for all applications. It is editable, so it can hold more
      // than the caller does.
      const defaultRole = APPLICATIONS_ROLE_ID;
      if (!isWildcardOrService(context.user)) {
        assertCallerHoldsRules({
          caller: context.user,
          rules: await resolveRoleRules([defaultRole]),
          action: "create an application",
        });
      }

      const id = crypto.randomUUID();
      const secret = generateSecret();
      // Hash with bcrypt via better-auth's hashPassword
      const secretHash = await hashPassword(secret);
      const now = new Date();

      await internalDb.transaction(async (tx) => {
        // Create application
        await tx.insert(schema.application).values({
          id,
          name,
          description: description ?? undefined,
          secretHash,
          createdById: userId,
          createdAt: now,
          updatedAt: now,
        });

        // Assign default "applications" role
        await tx.insert(schema.applicationRole).values({
          applicationId: id,
          roleId: defaultRole,
        });
      });

      context.logger.info(
        `Created application: ${name} (${id})`,
      );

      return {
        application: {
          id,
          name,
          description: description ?? undefined,
          roles: [defaultRole],
          createdById: userId,
          createdAt: now,
        },
        secret: `ck_${id}_${secret}`, // Full secret - only shown once!
      };
    },
  );

  const updateApplication = os.updateApplication.handler(
    async ({ input, context }) => {
      const { id, name, description, roles } = input;

      // Check if application exists
      const existing = await internalDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, id))
        .limit(1);

      if (existing.length === 0) {
        throw notFound({ what: "Application", id: id });
      }

      // Delegation guard: a non-`*` application manager may only modify an
      // application whose authority they already hold, and only grant it roles
      // whose rules they hold.
      await assertMayModifyApplication({
        caller: context.user,
        applicationId: id,
      });
      if (roles !== undefined && !isWildcardOrService(context.user)) {
        const currentRows = await internalDb
          .select({ roleId: schema.applicationRole.roleId })
          .from(schema.applicationRole)
          .where(eq(schema.applicationRole.applicationId, id));
        const currentRoleIds = new Set(currentRows.map((r) => r.roleId));
        assertCallerHoldsRules({
          caller: context.user,
          rules: await resolveRoleRules(
            roles.filter((r) => !currentRoleIds.has(r)),
          ),
          action: "assign these roles to the application",
        });
      }

      await internalDb.transaction(async (tx) => {
        // Update application fields
        const updates: {
          name?: string;
          description?: string | null;
          updatedAt: Date;
        } = {
          updatedAt: new Date(),
        };
        if (name !== undefined) updates.name = name;
        if (description !== undefined) updates.description = description;

        await tx
          .update(schema.application)
          .set(updates)
          .where(eq(schema.application.id, id));

        // Update roles if provided
        if (roles !== undefined) {
          // Delete existing role mappings
          await tx
            .delete(schema.applicationRole)
            .where(eq(schema.applicationRole.applicationId, id));

          // Insert new role mappings
          if (roles.length > 0) {
            await tx.insert(schema.applicationRole).values(
              roles.map((roleId) => ({
                applicationId: id,
                roleId,
              })),
            );
          }
        }
      });
    },
  );

  const getApplicationUsage = os.getApplicationUsage.handler(
    async ({ input: { id }, context }) => {
      const [existing] = await internalDb
        .select({ id: schema.application.id })
        .from(schema.application)
        .where(eq(schema.application.id, id))
        .limit(1);
      if (!existing) throw notFound({ what: "Application", id });
      return aggregateApplicationUsage({
        contributors: sessionDeps.listApplicationUsageContributors?.() ?? [],
        applicationId: id,
        filterReadableIds: createFilterAccessibleIds({
          user: context.user,
          auth: context.auth,
        }),
        onError: ({ contributorId, message }) =>
          context.logger.warn(`Application usage source "${contributorId}" failed: ${message}`),
      });
    },
  );

  const deleteApplication = os.deleteApplication.handler(
    async ({ input: { id }, context }) => {
      // Check if application exists
      const existing = await internalDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, id))
        .limit(1);

      if (existing.length === 0) {
        throw notFound({ what: "Application", id: id });
      }

      // Cascade delete is handled by FK constraint on applicationRole
      // Just delete the application
      await internalDb
        .delete(schema.application)
        .where(eq(schema.application.id, id));

      context.logger.info(`Deleted application: ${id}`);
    },
  );

  const regenerateApplicationSecret = os.regenerateApplicationSecret.handler(
    async ({ input: { id }, context }) => {
      // Check if application exists
      const existing = await internalDb
        .select()
        .from(schema.application)
        .where(eq(schema.application.id, id))
        .limit(1);

      if (existing.length === 0) {
        throw notFound({ what: "Application", id: id });
      }

      // Delegation guard: re-keying an application hands its full authority
      // to the caller, so they must already hold all of it.
      await assertMayModifyApplication({
        caller: context.user,
        applicationId: id,
      });

      const secret = generateSecret();
      const secretHash = await hashPassword(secret);

      await internalDb
        .update(schema.application)
        .set({ secretHash, updatedAt: new Date() })
        .where(eq(schema.application.id, id));

      context.logger.info(
        `Regenerated secret for application: ${id}`,
      );

      return { secret: `ck_${id}_${secret}` };
    },
  );

  // S2S: a user's live roles, rules and teams (same enrichment as a session).
  const enrichUserPrincipal = os.enrichUserPrincipal.handler(
    async ({ input }) => {
      const [row] = await internalDb
        .select()
        .from(schema.user)
        .where(eq(schema.user.id, input.userId))
        .limit(1);
      if (!row) return null;
      const enriched = await enrichUser({
        user: row,
        db: internalDb,
        authCache,
        getCapabilities,
      });
      if (!enriched) return null;
      return {
        id: enriched.id,
        name: enriched.name ?? row.name,
        roles: enriched.roles ?? [],
        accessRules: enriched.accessRules ?? [],
        teamIds: enriched.teamIds ?? [],
      };
    },
  );

  // S2S: resolve an application principal live for the app-principal token path.
  const enrichApplicationPrincipal = os.enrichApplicationPrincipal.handler(
    async ({ input }) => {
      const enriched = await resolveApplicationPrincipal(
        input.applicationId,
        internalDb,
        getCapabilities,
      );
      return enriched ?? null;
    },
  );

  // List applications the caller may bind as an automation's service account.
  // An app is bindable only when its access rules and teams are a subset of the
  // caller's (no privilege escalation); `*`-holders may bind anything.
  const getBindableApplications = os.getBindableApplications.handler(
    async ({ input, context }) => {
      // The picker (UI) only needs id/name/description; the AI propose /
      // service-account flow needs each app's effective rules to match against
      // an action's `requiredAccessRules`, and opts in via `includeAccessRules`.
      const includeAccessRules = input?.includeAccessRules ?? false;
      const callerRules = isRealUser(context.user)
        ? (context.user.accessRules ?? [])
        : [];
      const callerIsAdmin = callerRules.includes("*");

      const apps = await internalDb.select().from(schema.application);

      // Fast path: a `*` caller may bind every application, and when the caller
      // did not ask for the apps' rules we can skip rule resolution entirely.
      // This keeps the editor's "Run as" picker a single query for admins (the
      // common case) instead of resolving every application on every open.
      if (callerIsAdmin && !includeAccessRules) {
        return apps.map((app) => ({
          id: app.id,
          name: app.name,
          description: app.description,
        }));
      }

      // Otherwise resolve every application's rules in a fixed number of queries
      // (not one query per app) — needed for the non-admin subset check and/or
      // to return `accessRules` when requested.
      const rulesByApp = await resolveAllApplicationAccessRules(
        internalDb,
        getCapabilities,
      );

      const teamsByApp = new Map<string, string[]>();
      for (const row of await internalDb.select().from(schema.applicationTeam)) {
        teamsByApp.set(row.applicationId, [
          ...(teamsByApp.get(row.applicationId) ?? []),
          row.teamId,
        ]);
      }
      const callerTeamIds = isRealUser(context.user)
        ? (context.user.teamIds ?? [])
        : [];

      const bindable: {
        id: string;
        name: string;
        description: string | null;
        accessRules?: string[];
      }[] = [];

      for (const app of apps) {
        const appRules = rulesByApp.get(app.id) ?? [];
        if (
          !callerIsAdmin &&
          !isApplicationBindable({
            appAccessRules: appRules,
            callerAccessRules: callerRules,
            appTeamIds: teamsByApp.get(app.id) ?? [],
            callerTeamIds,
          })
        ) {
          continue;
        }
        bindable.push({
          id: app.id,
          name: app.name,
          description: app.description,
          ...(includeAccessRules ? { accessRules: appRules } : {}),
        });
      }

      return bindable;
    },
  );

  // ==========================================================================
  // TEAM MANAGEMENT HANDLERS
  // ==========================================================================

  // --- Team-scoped read authorization ---------------------------------------
  // The team read / self-service surfaces (the Teams page, the "Who can change
  // this" editor) are reached by team MEMBERS and MANAGERS, who hold a per-team
  // ReBAC grant, NOT the global `teams.read` rule. Those procedures are therefore
  // gated `access: []` in the contract (so the middleware doesn't 403 a team
  // manager) and scoped HERE: a global `teams.read` holder - or a trusted service
  // - sees everything; everyone else sees only the team(s) they belong to as a
  // member or manager. WRITE procedures keep enforcing `assertTeamManagementAccess`.
  //
  // `hasGlobalTeamsRead` is a module-scope helper (see above); the two below
  // close over `internalDb` so they stay local.

  /** Team ids the caller belongs to as a MEMBER or a MANAGER (managers are not
   * necessarily members). Empty for anonymous callers. */
  const scopedTeamIdsFor = async (
    user: AuthUser | undefined,
  ): Promise<Set<string>> => {
    if (user?.type === "application" && user.id) {
      const rows = await internalDb
        .select({ teamId: schema.applicationTeam.teamId })
        .from(schema.applicationTeam)
        .where(eq(schema.applicationTeam.applicationId, user.id));
      return new Set(rows.map((r) => r.teamId));
    }
    if (!isRealUser(user)) return new Set();
    const [memberRows, managerRows] = await Promise.all([
      internalDb
        .select({ teamId: schema.userTeam.teamId })
        .from(schema.userTeam)
        .where(eq(schema.userTeam.userId, user.id)),
      internalDb
        .select({ teamId: schema.teamManager.teamId })
        .from(schema.teamManager)
        .where(eq(schema.teamManager.userId, user.id)),
    ]);
    return new Set([
      ...memberRows.map((r) => r.teamId),
      ...managerRows.map((r) => r.teamId),
    ]);
  };

  /** Throw FORBIDDEN unless the caller may read the given team (global read, a
   * service, or a member/manager of it). */
  const assertTeamVisible = async (
    user: AuthUser | undefined,
    teamId: string,
  ): Promise<void> => {
    if (hasGlobalTeamsRead(user)) return;
    const scope = await scopedTeamIdsFor(user);
    if (!scope.has(teamId)) {
      throw new ORPCError("FORBIDDEN", {
        message: "You do not have access to this team.",
      });
    }
  };

  const getTeams = os.getTeams.handler(async ({ context }) => {
    const teams = await internalDb.select().from(schema.team);
    const memberCounts = await internalDb
      .select({ teamId: schema.userTeam.teamId })
      .from(schema.userTeam);

    const userId = isRealUser(context.user) ? context.user.id : undefined;
    const managerRows = userId
      ? await internalDb
          .select()
          .from(schema.teamManager)
          .where(eq(schema.teamManager.userId, userId))
      : [];
    const managedTeamIds = new Set(managerRows.map((m) => m.teamId));

    // Scope: everyone without global read sees ONLY their own team(s).
    const globalRead = hasGlobalTeamsRead(context.user);
    const scope = globalRead ? null : await scopedTeamIdsFor(context.user);
    const visibleTeams = globalRead
      ? teams
      : teams.filter((t) => scope!.has(t.id));

    // Systems per team: ONE grouped query for the whole visible list.
    const parentTypes = [
      ...new Set(
        (resourceResolverRegistry?.inheritance?.list() ?? []).map(
          (edge) => edge.parentType,
        ),
      ),
    ];
    const systemCounts = await tupleStore.countParentObjectsByTeam({
      teamIds: visibleTeams.map((t) => t.id),
      parentTypes,
    });

    return visibleTeams.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      memberCount: memberCounts.filter((m) => m.teamId === t.id).length,
      isManager: managedTeamIds.has(t.id),
      systemCount: systemCounts.get(t.id) ?? 0,
    }));
  });

  const getTeam = os.getTeam.handler(async ({ input, context }) => {
    // Scope: only a global-read holder / service or a member/manager of THIS
    // team may read it. Return undefined otherwise (no existence leak).
    if (!hasGlobalTeamsRead(context.user)) {
      const scope = await scopedTeamIdsFor(context.user);
      if (!scope.has(input.teamId)) return;
    }
    const teams = await internalDb
      .select()
      .from(schema.team)
      .where(eq(schema.team.id, input.teamId))
      .limit(1);
    if (teams.length === 0) return;

    const team = teams[0];
    const memberRows = await internalDb
      .select({ userId: schema.userTeam.userId })
      .from(schema.userTeam)
      .where(eq(schema.userTeam.teamId, team.id));
    const managerRows = await internalDb
      .select({ userId: schema.teamManager.userId })
      .from(schema.teamManager)
      .where(eq(schema.teamManager.teamId, team.id));

    const userIds = [
      ...new Set([
        ...memberRows.map((m) => m.userId),
        ...managerRows.map((m) => m.userId),
      ]),
    ];
    const users =
      userIds.length > 0
        ? await internalDb
            .select({
              id: schema.user.id,
              name: schema.user.name,
              email: schema.user.email,
            })
            .from(schema.user)
            .where(inArray(schema.user.id, userIds))
        : [];
    const userMap = new Map(users.map((u) => [u.id, u]));
    const applications = await internalDb
      .select({ id: schema.application.id, name: schema.application.name })
      .from(schema.applicationTeam)
      .innerJoin(
        schema.application,
        eq(schema.application.id, schema.applicationTeam.applicationId),
      )
      .where(eq(schema.applicationTeam.teamId, team.id))
      .orderBy(schema.application.name, schema.application.id);

    return {
      id: team.id,
      name: team.name,
      description: team.description,
      members: memberRows
        .map((m) => userMap.get(m.userId))
        .filter((u): u is NonNullable<typeof u> => u !== undefined),
      managers: managerRows
        .map((m) => userMap.get(m.userId))
        .filter((u): u is NonNullable<typeof u> => u !== undefined),
      applications,
    };
  });

  const createTeam = os.createTeam.handler(async ({ input, context }) => {
    const id = crypto.randomUUID();
    const now = new Date();
    await internalDb.insert(schema.team).values({
      id,
      name: input.name,
      description: input.description,
      createdAt: now,
      updatedAt: now,
    });
    context.logger.info(`Created team: ${input.name}`);
    return { id };
  });

  const updateTeam = os.updateTeam.handler(async ({ input, context }) => {
    const { id, name, description } = input;

    await assertTeamManagementAccess({
      user: context.user,
      teamId: id,
      internalDb,
    });

    const updates: {
      name?: string;
      description?: string | null;
      updatedAt: Date;
    } = {
      updatedAt: new Date(),
    };
    if (name !== undefined) updates.name = name;
    if (description !== undefined) updates.description = description;
    await internalDb
      .update(schema.team)
      .set(updates)
      .where(eq(schema.team.id, id));
    context.logger.info(`Updated team: ${id}`);
  });

  const deleteTeam = os.deleteTeam.handler(async ({ input: { id }, context }) => {
    await assertTeamManagementAccess({
      user: context.user,
      teamId: id,
      internalDb,
    });
    await assertNothingLosesItsLastTeam({
      objects: await tupleStore.listPrivateObjectsOnlyReachedBy({ teamId: id }),
      nextStep: "delete the team",
    });
    await internalDb.transaction(async (tx) => {
      // A grant being written for this team finishes first (it holds a share
      // lock on the team), so none is left behind.
      await tx
        .select({ id: schema.team.id })
        .from(schema.team)
        .where(eq(schema.team.id, id))
        .for("update");
      await tx.delete(schema.userTeam).where(eq(schema.userTeam.teamId, id));
      await tx
        .delete(schema.teamManager)
        .where(eq(schema.teamManager.teamId, id));
      await tx
        .delete(schema.applicationTeam)
        .where(eq(schema.applicationTeam.teamId, id));
      // relation_tuple has no FK (polymorphic subject), so its rows for this
      // team must be cleared explicitly (this also removes the team's grants +
      // create-capability tuples).
      await tx
        .delete(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.subjectType, "team"),
            eq(schema.relationTuple.subjectId, id),
          ),
        );
      await tx.delete(schema.team).where(eq(schema.team.id, id));
      // Recorded with the deletion, so other plugins hear of it even if this
      // instance stops right after.
      await context.emitHook({
        hook: authGrantHooks.teamDeleted,
        payload: { teamId: id },
        tx,
      });
    });
    // Every grant of the team is gone.
    // A team's read set (team notification channels) changed with its grants.
    await authCache.invalidateTeamReadable();
    await context.emitHook({
      hook: authGrantHooks.teamGrantsChanged,
      payload: {
        teamIds: [id],
        objectIds: [],
      },
    });
    context.logger.info(`Deleted team: ${id}`);
  });

  const addUserToTeam = os.addUserToTeam.handler(async ({ input, context }) => {
    await assertTeamManagementAccess({
      user: context.user,
      teamId: input.teamId,
      internalDb,
    });
    await internalDb
      .insert(schema.userTeam)
      .values({ userId: input.userId, teamId: input.teamId })
      .onConflictDoNothing();
  });

  const removeUserFromTeam = os.removeUserFromTeam.handler(
    async ({ input, context }) => {
      await assertTeamManagementAccess({
        user: context.user,
        teamId: input.teamId,
        internalDb,
      });
      await internalDb
        .delete(schema.userTeam)
        .where(
          and(
            eq(schema.userTeam.userId, input.userId),
            eq(schema.userTeam.teamId, input.teamId),
          ),
        );
    },
  );

  const addApplicationToTeam = os.addApplicationToTeam.handler(
    async ({ input: { teamId, applicationId }, context }) => {
      await assertTeamManagementAccess({ user: context.user, teamId, internalDb });
      const [[team], [application]] = await Promise.all([
        internalDb
          .select({ id: schema.team.id })
          .from(schema.team)
          .where(eq(schema.team.id, teamId))
          .limit(1),
        internalDb
          .select({ id: schema.application.id })
          .from(schema.application)
          .where(eq(schema.application.id, applicationId))
          .limit(1),
      ]);
      if (!team) throw notFound({ what: "Team", id: teamId });
      if (!application) throw notFound({ what: "Application", id: applicationId });
      // The same guard as every other change of an application's authority.
      await assertMayModifyApplication({ caller: context.user, applicationId });
      await internalDb
        .insert(schema.applicationTeam)
        .values({ applicationId, teamId })
        .onConflictDoNothing();
      context.logger.info(`Added application ${applicationId} to team ${teamId}`);
    },
  );

  // Taking access away needs no authority over the application.
  const removeApplicationFromTeam = os.removeApplicationFromTeam.handler(
    async ({ input: { teamId, applicationId }, context }) => {
      await assertTeamManagementAccess({ user: context.user, teamId, internalDb });
      await internalDb
        .delete(schema.applicationTeam)
        .where(
          and(
            eq(schema.applicationTeam.applicationId, applicationId),
            eq(schema.applicationTeam.teamId, teamId),
          ),
        );
      context.logger.info(`Removed application ${applicationId} from team ${teamId}`);
    },
  );

  const addTeamManager = os.addTeamManager.handler(
    async ({ input, context }) => {
      await assertTeamManagementAccess({
        user: context.user,
        teamId: input.teamId,
        internalDb,
      });
      await internalDb
        .insert(schema.teamManager)
        .values({ userId: input.userId, teamId: input.teamId })
        .onConflictDoNothing();
    },
  );

  const removeTeamManager = os.removeTeamManager.handler(
    async ({ input, context }) => {
      await assertTeamManagementAccess({
        user: context.user,
        teamId: input.teamId,
        internalDb,
      });
      await internalDb
        .delete(schema.teamManager)
        .where(
          and(
            eq(schema.teamManager.userId, input.userId),
            eq(schema.teamManager.teamId, input.teamId),
          ),
        );
    },
  );

  // The single ReBAC store (relation tuples) backing the whole access layer.
  const inheritance = resourceResolverRegistry?.inheritance;
  const tupleStore = new RelationTupleStore(internalDb, inheritance);

  // The anonymous privacy filter caches the private-id set PER TYPE. A child
  // type's set (children of private systems) also depends on its parent links,
  // so a contributor reports link changes here and the cached entry is dropped
  // cluster-wide (shared cache). A parent type's privacy change drops its child
  // types' entries too (see `invalidatePrivacyOf`).
  inheritance?.onLinksChanged(async ({ childType }) => {
    await authCache.invalidatePrivateObjectIds(childType);
    // What a team reads of the child type follows its system links too.
    await authCache.invalidateTeamReadable(childType);
  });
  // An edit is about to detach a child from its last system: what the system
  // gave it (privacy, teams) moves onto the child first. A failure is thrown, so
  // the owning plugin does not write the edit.
  inheritance?.onLastLinkRemoval(async ({ childType, childId }) => {
    const kept = await tupleStore.keepPrivateWhenUnlinked({
      objectType: childType,
      objectId: childId,
    });
    if (!kept) return;
    await authCache.invalidatePrivateObjectIds(childType);
    await authCache.invalidateTeamReadable(childType);
    if (kept.teamIds.length === 0) return;
    await sessionDeps.getEmitHook?.()?.({
      hook: authGrantHooks.teamGrantsChanged,
      payload: kept,
    });
  });
  const invalidatePrivacyOf = async (objectType: string) => {
    await authCache.invalidatePrivateObjectIds(objectType);
    for (const childType of inheritance?.childTypesOf(objectType) ?? []) {
      await authCache.invalidatePrivateObjectIds(childType);
    }
  };

  // Nobody without a team role can open a private object, administrators
  // included, so taking away its last team would lose it while its checks and
  // automations keep running. Objects their plugin says no longer exist (or
  // whose plugin is not installed) do not count.
  const assertNothingLosesItsLastTeam = async ({
    objects,
    nextStep,
  }: {
    objects: ReadonlyArray<{ objectType: string; objectId: string }>;
    /** What the caller wants to do, for the sentence: "delete the team". */
    nextStep: string;
  }): Promise<void> => {
    if (objects.length === 0) return;
    const kinds = new Map(
      (accessRuleRegistry.getResourceKinds?.() ?? []).map((kind) => [
        kind.resourceType,
        resolveText(kind.label),
      ]),
    );
    const stranded: Array<{ objectType: string; objectId: string; name: string }> = [];
    for (const objectType of new Set(objects.map((o) => o.objectType))) {
      const resolver = resourceResolverRegistry?.get(objectType);
      if (!resolver) continue;
      const names = await resourceNamesOf({
        resolver,
        ids: objects
          .filter((o) => o.objectType === objectType)
          .map((o) => o.objectId),
      });
      for (const [objectId, name] of names) {
        stranded.push({ objectType, objectId, name });
      }
    }
    if (stranded.length === 0) return;
    const shown = stranded.slice(0, MAX_NAMED_OBJECTS);
    const more = stranded.length - shown.length;
    throw new ORPCError("CONFLICT", {
      message:
        `Nobody could open these private items any more: ${shown
          .map(({ name, objectType }) => {
            const kind = kinds.get(objectType);
            return kind ? `${name} (${kind})` : name;
          })
          .join(", ")}${more > 0 ? ` and ${more} more` : ""}. ` +
        `Give another team access to them, or make them visible to everyone, then ${nextStep}.`,
      data: {
        reason: "private_objects_without_team",
        total: stranded.length,
        objects: shown,
      },
    });
  };

  /**
   * The caller's teams, as far as their credential may use what those teams
   * hold: none when an OAuth token was not granted `rule`.
   */
  const callerTeamIdsFor = async ({
    user,
    rule,
  }: {
    user: AuthUser | undefined;
    rule: string;
  }): Promise<string[]> =>
    user &&
    (user.type === "user" || user.type === "application") &&
    credentialCoversRule({ user, rule })
      ? resolveUserTeamIds(user.id, user.type)
      : [];

  // Resolve a principal's team ids (users and applications use distinct tables).
  const resolveUserTeamIds = async (
    userId: string,
    userType: "user" | "application",
  ): Promise<string[]> => {
    const isUser = userType === "user";
    const teamTable = isUser ? schema.userTeam : schema.applicationTeam;
    const idCol = isUser
      ? schema.userTeam.userId
      : schema.applicationTeam.applicationId;
    const teamIdCol = isUser
      ? schema.userTeam.teamId
      : schema.applicationTeam.teamId;
    const rows = await internalDb
      .select({ teamId: teamIdCol })
      .from(teamTable)
      .where(eq(idCol, userId));
    return rows.map((r) => r.teamId);
  };

  // Reject grants for a resource type no plugin registers. The kinds come from
  // the contracts (`getResourceKinds`), so this catches typos and junk types
  // that would create inert "phantom" tuples. When the registry is unavailable
  // (e.g. unit tests), validation is skipped rather than failing closed.
  const assertKnownResourceType = (resourceType: string) => {
    const kinds = accessRuleRegistry.getResourceKinds?.();
    if (!kinds) return;
    if (!kinds.some((k) => k.resourceType === resourceType)) {
      throw new ORPCError("BAD_REQUEST", {
        message: `Unknown resource type "${resourceType}". It is not registered by any installed plugin.`,
      });
    }
  };

  // Who has access to an object + whether it is public (the privacy marker).
  const listObjectRelations = os.listObjectRelations.handler(
    async ({ input, context }) => {
      const { teams, isPublic } = await tupleStore.listObjectRelations({
        objectType: input.objectType,
        objectId: input.objectId,
      });
      if (teams.length === 0) return { teams: [], isPublic };
      // Scope: a global teams.read holder sees every grant; otherwise the caller
      // must have a STAKE - be a member/manager of a team granted on this object
      // - so an unrelated user can't enumerate a resource's team access. The
      // public flag is always returned.
      if (!hasGlobalTeamsRead(context.user)) {
        const scope = await scopedTeamIdsFor(context.user);
        if (!teams.some((t) => scope.has(t.teamId))) {
          return { teams: [], isPublic };
        }
      }
      const nameRows = await internalDb
        .select({ id: schema.team.id, name: schema.team.name })
        .from(schema.team)
        .where(
          inArray(
            schema.team.id,
            teams.map((t) => t.teamId),
          ),
        );
      const nameById = new Map(nameRows.map((r) => [r.id, r.name]));
      return {
        teams: teams.map((t) => ({
          teamId: t.teamId,
          teamName: nameById.get(t.teamId) ?? unknownName({ thing: "team" }),
          relation: asRelation(t.relation),
        })),
        isPublic,
      };
    },
  );

  const listObjectRelationsBulk = os.listObjectRelationsBulk.handler(
    async ({ input, context }) => {
      if (input.objectIds.length === 0) return { objects: [] };
      const rawResults = await tupleStore.listObjectRelationsBulk({
        objectType: input.objectType,
        objectIds: input.objectIds,
      });
      // Scope (same STAKE rule as listObjectRelations, applied per object): a
      // global teams.read holder sees every grant; otherwise an object's team
      // grants are hidden unless the caller is a member/manager of one of them.
      const scope = hasGlobalTeamsRead(context.user)
        ? null
        : await scopedTeamIdsFor(context.user);
      const results = scope
        ? rawResults.map((r) =>
            r.teams.some((t) => scope.has(t.teamId)) ? r : { ...r, teams: [] },
          )
        : rawResults;
      // Resolve every referenced team name in ONE query across all objects.
      const allTeamIds = [
        ...new Set(results.flatMap((r) => r.teams.map((t) => t.teamId))),
      ];
      const nameById = new Map<string, string>();
      if (allTeamIds.length > 0) {
        const nameRows = await internalDb
          .select({ id: schema.team.id, name: schema.team.name })
          .from(schema.team)
          .where(inArray(schema.team.id, allTeamIds));
        for (const r of nameRows) nameById.set(r.id, r.name);
      }
      return {
        objects: results.map((r) => ({
          objectId: r.objectId,
          teams: r.teams.map((t) => ({
            teamId: t.teamId,
            teamName: nameById.get(t.teamId) ?? unknownName({ thing: "team" }),
            relation: asRelation(t.relation),
          })),
          isPublic: r.isPublic,
        })),
      };
    },
  );

  // Delegation authz for editing a resource's TEAM ACCESS (writeRelation /
  // removeRelation / setObjectPublic). The caller must be able to MANAGE the
  // specific (objectType, objectId): a global `auth.teams.manage` admin, OR
  // someone who can manage this exact object per the ReBAC engine - the object's
  // own `<type>.manage` global rule (on a non-private object), or membership of a
  // team holding an editor/owner grant on it. A viewer-only team, or a caller
  // with no grant and no global rule, is READ-ONLY and cannot elevate its own or
  // another team's access. Privacy is respected by construction: `tupleStore.check`
  // closes the global path for a team-private object, so a global resource-manager
  // who is not on a granted team cannot reach a private object (only a
  // teams.manage admin or a granted team can).
  const canEditObjectAccess = async ({
    user,
    objectType,
    objectId,
  }: {
    user: AuthUser | undefined;
    objectType: string;
    objectId: string;
  }): Promise<boolean> => {
    if (user?.type === "service") return true;
    // Global access-control admin may edit any object's team access.
    if (
      isAccessRuleSatisfied(user?.accessRules ?? [], authAccess.teams.manage)
    ) {
      return true;
    }
    // Otherwise the caller must be able to SHARE this exact object: be an Owner
    // of it (directly, or through the system it is attached to), or hold its
    // global manage rule on a non-private object. The object's global manage rule
    // is `${objectType}.manage` by the RLAC keying convention (resourceType
    // `${pluginId}.${resource}` <-> rule id `${resource}.manage`).
    const rules = user?.accessRules ?? [];
    const hasResourceManage = isRuleGranted({
      granted: rules,
      rule: `${objectType}.manage`,
    });
    const userTeamIds = await callerTeamIdsFor({ user, rule: `${objectType}.manage` });
    return tupleStore.check({
      objectType,
      objectId,
      userTeamIds,
      action: "share",
      hasGlobalAccess: hasResourceManage,
    });
  };

  // NOTE (spike): per-object authorization for these three writes now lives in
  // the contract via the `objectRef` instanceAccess mode and is enforced by
  // `autoAuthMiddleware` BEFORE the handler runs - the handlers no longer
  // hand-roll `assertCanEditObjectAccess`. `canEditObjectAccess` survives only as
  // the shared predicate behind the `canManageObjectAccess` verdict query (which
  // returns a boolean and so cannot be a middleware gate). Phase 3 of the plan
  // derives that verdict from the same contract and removes the query.
  const writeRelation = os.writeRelation.handler(async ({ input, context }) => {
    assertKnownResourceType(input.objectType);
    await refuseUnknownTeam(() =>
      tupleStore.setTeamRelation({
        objectType: input.objectType,
        objectId: input.objectId,
        teamId: input.teamId,
        relation: input.relation,
        requireTeam: true,
      }),
    );
    // Making a team the owner demotes the previous owner to editor: only the
    // object's grants changed, so naming the written team is enough for
    // listeners that re-derive "systems a team owns or edits" (both keep
    // managing). Emitted after the write committed.
    // A team's read set (team notification channels) changed with its grants.
    await authCache.invalidateTeamReadable();
    await context.emitHook({
      hook: authGrantHooks.teamGrantsChanged,
      payload: {
        teamIds: [input.teamId],
        objectType: input.objectType,
        objectIds: [input.objectId],
      },
    });
  });

  const removeRelation = os.removeRelation.handler(async ({ input, context }) => {
    await assertNothingLosesItsLastTeam({
      objects: await tupleStore.listPrivateObjectsOnlyReachedBy({
        teamId: input.teamId,
        object: { objectType: input.objectType, objectId: input.objectId },
      }),
      nextStep: "remove this team",
    });
    await tupleStore.removeTeamFromObject({
      objectType: input.objectType,
      objectId: input.objectId,
      teamId: input.teamId,
    });
    // A team's read set (team notification channels) changed with its grants.
    await authCache.invalidateTeamReadable();
    await context.emitHook({
      hook: authGrantHooks.teamGrantsChanged,
      payload: {
        teamIds: [input.teamId],
        objectType: input.objectType,
        objectIds: [input.objectId],
      },
    });
  });

  const setObjectPublic = os.setObjectPublic.handler(async ({ input }) => {
    assertKnownResourceType(input.objectType);
    await tupleStore.setObjectPublic({
      objectType: input.objectType,
      objectId: input.objectId,
      isPublic: input.isPublic,
    });
    // The anonymous privacy filter caches the private-id set per type (and a
    // system's privacy decides the private set of everything attached to it).
    await invalidatePrivacyOf(input.objectType);
  });

  const canManageObjectAccess = os.canManageObjectAccess.handler(
    async ({ input, context }) => ({
      allowed: await canEditObjectAccess({
        user: context.user,
        objectType: input.objectType,
        objectId: input.objectId,
      }),
    }),
  );

  // S2S engine endpoints (called by the auth middleware).
  const check = os.check.handler(async ({ input }) => {
    const userTeamIds = await resolveUserTeamIds(input.userId, input.userType);
    const hasAccess = await tupleStore.check({
      objectType: input.objectType,
      objectId: input.objectId,
      userTeamIds,
      action: input.action,
      hasGlobalAccess: input.hasGlobalAccess,
    });
    return { hasAccess };
  });

  const listObjectsForTeams = os.listObjectsForTeams.handler(
    async ({ input }) => ({
      objectIds: await tupleStore.listObjectsForTeams({
        objectType: input.objectType,
        teamIds: input.teamIds,
        relations: input.relations,
        inheritedAction: input.inheritedAction,
      }),
    }),
  );

  const getObjectOwners = os.getObjectOwners.handler(async ({ input }) => ({
    owners: await tupleStore.getObjectOwners({
      objectType: input.objectType,
      objectIds: input.objectIds,
      fallbackToEditors: input.fallbackToEditors,
    }),
  }));

  const listAccessibleObjectIds = os.listAccessibleObjectIds.handler(
    async ({ input }) => {
      if (input.objectIds.length === 0) return [];
      const userTeamIds = await resolveUserTeamIds(
        input.userId,
        input.userType,
      );
      return tupleStore.listAccessibleObjectIds({
        objectType: input.objectType,
        candidateIds: input.objectIds,
        userTeamIds,
        action: input.action,
        hasGlobalAccess: input.hasGlobalAccess,
      });
    },
  );

  const resolveReadScope = os.resolveReadScope.handler(async ({ input }) => {
    const userTeamIds =
      input.userId && input.userType
        ? await resolveUserTeamIds(input.userId, input.userType)
        : [];
    const scope = await tupleStore.resolveReadScope({
      objectType: input.objectType,
      userTeamIds,
      action: input.action,
      hasGlobalAccess: input.hasGlobalAccess,
      loadPrivateIds: () =>
        authCache.resolvePrivateObjectIds({
          objectType: input.objectType,
          loadIds: () =>
            tupleStore.listPrivateObjectIds({ objectType: input.objectType }),
        }),
    });
    return scope.kind === "all"
      ? { kind: "all" as const, except: [...scope.except] }
      : { kind: "ids" as const, ids: [...scope.ids] };
  });

  // Cache-first: the shared entry this writes is the one `core/backend`'s
  // anonymous privacy filter reads; every privacy write invalidates it.
  const listPrivateObjectIds = os.listPrivateObjectIds.handler(
    async ({ input }) =>
      authCache.resolvePrivateObjectIds({
        objectType: input.objectType,
        loadIds: () =>
          tupleStore.listPrivateObjectIds({ objectType: input.objectType }),
      }),
  );

  // What is attached to an object may be private (and reachable) only through
  // it, so its privacy and teams move onto those things before it goes.
  const keepChildrenPrivate = os.keepChildrenPrivate.handler(
    async ({ input, context }) => {
      const changes = await tupleStore.keepChildrenPrivate(input);
      for (const { objectType, objectIds, teamIds } of changes) {
        await authCache.invalidatePrivateObjectIds(objectType);
        await authCache.invalidateTeamReadable(objectType);
        if (teamIds.length === 0) continue;
        await context.emitHook({
          hook: authGrantHooks.teamGrantsChanged,
          payload: { teamIds, objectType, objectIds },
        });
      }
    },
  );

  const deleteObjectRelations = os.deleteObjectRelations.handler(
    async ({ input }) => {
      // Once more for a deleter that did not ask for it before the delete.
      for (const { objectType } of await tupleStore.keepChildrenPrivate(input)) {
        await authCache.invalidateTeamReadable(objectType);
      }
      await internalDb
        .delete(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.objectType, input.objectType),
            eq(schema.relationTuple.objectId, input.objectId),
          ),
        );
      // A deleted object may have carried the privacy marker.
      await invalidatePrivacyOf(input.objectType);
    },
  );

  const hasAnyTypeGrant = os.hasAnyTypeGrant.handler(async ({ input }) => {
    const userTeamIds = await resolveUserTeamIds(input.userId, input.userType);
    if (userTeamIds.length === 0) return { hasGrant: false };
    const hasGrant = await tupleStore.hasAnyTypeGrant({
      objectType: input.objectType,
      userTeamIds,
      action: input.action,
      includeCreator: input.includeCreator,
    });
    return { hasGrant };
  });

  const isTeamManager = os.isTeamManager.handler(async ({ input }) => ({
    isTeamManager: await userManagesAnyTeam(input.userId),
  }));

  const teamExists = async (teamId: string): Promise<boolean> => {
    const [row] = await internalDb
      .select({ id: schema.team.id })
      .from(schema.team)
      .where(eq(schema.team.id, teamId))
      .limit(1);
    return !!row;
  };

  const isManagerOfTeam = os.isManagerOfTeam.handler(async ({ input }) => {
    const [team] = await internalDb
      .select({ name: schema.team.name })
      .from(schema.team)
      .where(eq(schema.team.id, input.teamId))
      .limit(1);
    if (!team) return { isManager: false, isMember: false, teamExists: false };
    const [[managerRow], [memberRow]] = await Promise.all([
      internalDb
        .select({ teamId: schema.teamManager.teamId })
        .from(schema.teamManager)
        .where(
          and(
            eq(schema.teamManager.teamId, input.teamId),
            eq(schema.teamManager.userId, input.userId),
          ),
        )
        .limit(1),
      internalDb
        .select({ teamId: schema.userTeam.teamId })
        .from(schema.userTeam)
        .where(
          and(
            eq(schema.userTeam.teamId, input.teamId),
            eq(schema.userTeam.userId, input.userId),
          ),
        )
        .limit(1),
    ]);
    return {
      isManager: !!managerRow,
      isMember: !!managerRow || !!memberRow,
      teamExists: true,
      teamName: team.name,
    };
  });

  // The team principal (see `team-principal.ts`). The team's own read set is
  // cached per (type, team) on the shared cache; grant writes and link changes
  // invalidate it above.
  const filterTeamReadable = os.filterTeamReadable.handler(async ({ input }) => {
    if (input.objectIds.length === 0) return { readableIds: [] };
    const exists = await teamExists(input.teamId);
    if (!exists) return { readableIds: [] };
    const readable = await authCache.resolveTeamReadableIds({
      objectType: input.objectType,
      teamId: input.teamId,
      loadIds: () =>
        tupleStore.listObjectsForTeams({
          objectType: input.objectType,
          teamIds: [input.teamId],
          relations: [...teamRolesSatisfying({ action: "read" })],
          inheritedAction: "read",
        }),
    });
    const publicReadable =
      input.readRule !== undefined &&
      isRuleGranted({
        granted: await loadAnonymousAccessRules(),
        rule: input.readRule,
      });
    const privateIds = publicReadable
      ? await authCache.resolvePrivateObjectIds({
          objectType: input.objectType,
          loadIds: () =>
            tupleStore.listPrivateObjectIds({ objectType: input.objectType }),
        })
      : [];
    return {
      readableIds: decideTeamReadable({
        objectIds: input.objectIds,
        teamExists: true,
        teamReadableIds: new Set(readable),
        publicReadable,
        privateIds: new Set(privateIds),
      }),
    };
  });

  const filterTeamsVouchedByManagers = os.filterTeamsVouchedByManagers.handler(
    async ({ input }) => {
      if (input.teamIds.length === 0) return { teamIds: [] };
      const managers = await internalDb
        .select({
          teamId: schema.teamManager.teamId,
          userId: schema.teamManager.userId,
        })
        .from(schema.teamManager)
        .where(inArray(schema.teamManager.teamId, input.teamIds));
      const holders = await usersHoldingRule({
        userIds: [...new Set(managers.map((m) => m.userId))],
        accessRule: input.accessRule,
      });
      return {
        teamIds: teamsVouchedByManagers({
          teamIds: input.teamIds,
          managers,
          ruleHolders: new Set(holders),
        }),
      };
    },
  );

  const getResourceKinds = os.getResourceKinds.handler(async () => {
    return {
      kinds: (accessRuleRegistry.getResourceKinds?.() ?? []).map((kind) => ({
        ...kind,
        label: resolveText(kind.label),
        labelPlural: resolveText(kind.labelPlural),
      })),
    };
  });

  // Resolve opaque grant resourceIds to display names via the owning plugin's
  // registered resolver. Unknown types/ids are simply omitted (the UI falls
  // back to the raw id). Resolver failures degrade to an empty map, never a 5xx.
  const resolveResourceNames = os.resolveResourceNames.handler(
    async ({ input, context }) => {
      const resolver = resourceResolverRegistry?.get(input.resourceType);
      if (!resolver || input.resourceIds.length === 0) return { names: {} };
      // Scope (handler-enforced, see `resolvableResourceIds`): global
      // teams.read resolves anything; everyone else only resources granted to
      // a team they are a member/manager of.
      const globalRead = hasGlobalTeamsRead(context.user);
      const callerTeamIds =
        globalRead ||
        !credentialCoversRule({
          user: context.user,
          rule: `${input.resourceType}.read`,
        })
          ? new Set<string>()
          : await scopedTeamIdsFor(context.user);
      const grantsByObject =
        globalRead || callerTeamIds.size === 0
          ? []
          : await tupleStore.listObjectRelationsBulk({
              objectType: input.resourceType,
              objectIds: [...new Set(input.resourceIds)],
            });
      const allowedIds = resolvableResourceIds({
        requestedIds: input.resourceIds,
        grantsByObject,
        callerTeamIds,
        hasGlobalTeamsRead: globalRead,
      });
      if (allowedIds.length === 0) return { names: {} };
      try {
        const map = await resourceNamesOf({ resolver, ids: allowedIds });
        return {
          names: Object.fromEntries(map),
          // The owning plugin answered, so an id it did not return is gone.
          missing: allowedIds.filter((id) => !map.has(id)),
        };
      } catch (error) {
        logger.error(
          `resolveResourceNames failed for ${input.resourceType}: ${String(error)}`,
        );
        return { names: {} };
      }
    },
  );

  // Search an owning plugin's resources for the team-grant picker.
  const searchResources = os.searchResources.handler(async ({ input }) => {
    const resolver = resourceResolverRegistry?.get(input.resourceType);
    if (!resolver) return { results: [] };
    try {
      const { items, total } = await resolver.search({
        query: input.query,
        limit: input.limit ?? 20,
      });
      return { results: items, ...(total === undefined ? {} : { total }) };
    } catch (error) {
      logger.error(
        `searchResources failed for ${input.resourceType}: ${String(error)}`,
      );
      return { results: [] };
    }
  });

  // The picker behind every `field.resource`: caller-scoped search + paging
  // and the display of an existing selection (pick-resources.ts, tested there).
  const pickResources = os.pickResources.handler(async ({ input, context }) => {
    const resolver = resourceResolverRegistry?.get(input.resourceType);
    if (!resolver) {
      return {
        items: [],
        hasMore: false,
        selected: input.selectedIds.map((id) => ({ id, name: null, accessible: false })),
      };
    }
    const user = context.user;
    const principalFor = async (action: PickAction): Promise<PickPrincipal> => {
      if (user?.type === "service") return { kind: "service" };
      if (!user || (user.type !== "user" && user.type !== "application")) {
        return { kind: "anonymous" };
      }
      const rule = pickRuleId({
        resourceType: input.resourceType,
        action,
        readAccessRuleId: resolver.readAccess?.qualifiedId,
      });
      return {
        kind: "member",
        hasGlobalRule: isRuleGranted({ granted: user.accessRules ?? [], rule }),
        teamIds: await callerTeamIdsFor({ user, rule }),
      };
    };
    const scopeFor = async (action: PickAction) =>
      resolvePickScope({
        principal: await principalFor(action),
        readScope: ({ hasGlobalAccess, userTeamIds }) =>
          tupleStore.resolveReadScope({
            objectType: input.resourceType,
            userTeamIds,
            action,
            hasGlobalAccess,
            loadPrivateIds: () =>
              authCache.resolvePrivateObjectIds({
                objectType: input.resourceType,
                loadIds: () =>
                  tupleStore.listPrivateObjectIds({ objectType: input.resourceType }),
              }),
          }),
      });
    try {
      const callerScope = await scopeFor(input.action);
      // A field that searches within a parent (`x-resource.within`) only
      // offers what is linked to it: the type's inheritance edge.
      const edge = inheritance?.get(input.resourceType);
      const pickScope =
        input.withinParentIds === undefined
          ? callerScope
          : restrictPickScope({
              scope: callerScope,
              linkedIds: await linkedChildIds({
                parentIds: input.withinParentIds,
                childrenOf: edge ? (args) => edge.childrenOf(args) : undefined,
              }),
            });
      const page = await pickPage({
        scope: excludeFromPickScope({ scope: pickScope, excludeIds: input.excludeIds }),
        query: input.query,
        limit: input.limit,
        offset: input.offset,
        search: async ({ query, limit }) => {
          const { items } = await resolver.search({ query, limit });
          return items;
        },
        resolveNames: (ids) => resourceNamesOf({ resolver, ids }),
      });
      if (input.selectedIds.length === 0) return { ...page, selected: [] };
      const readScope = input.action === "read" ? callerScope : await scopeFor("read");
      const names = await resourceNamesOf({ resolver, ids: [...new Set(input.selectedIds)] });
      return {
        ...page,
        selected: describeSelected({ ids: input.selectedIds, pickScope, readScope, names }),
      };
    } catch (error) {
      logger.error(`pickResources failed for ${input.resourceType}: ${String(error)}`);
      return {
        items: [],
        hasMore: false,
        selected: input.selectedIds.map((id) => ({ id, name: null, accessible: false })),
      };
    }
  });

  // Search for the "add a resource to this team" picker, limited to what the
  // caller may SHARE. An admin sees every match; anyone else is filtered through
  // the same share check as `canEditObjectAccess` (Owner team role, directly or
  // through a system, or the type's global manage rule on a non-private object).
  const searchShareableResources = os.searchShareableResources.handler(
    async ({ input, context }) => {
      const resolver = resourceResolverRegistry?.get(input.resourceType);
      if (!resolver) return { results: [] };
      const user = context.user;
      const isAdmin =
        user?.type === "service" ||
        isAccessRuleSatisfied(user?.accessRules ?? [], authAccess.teams.manage);
      try {
        if (isAdmin) {
          const { items, total } = await resolver.search({
            query: input.query,
            limit: input.limit ?? 20,
          });
          return {
            results: items,
            ...(total === undefined ? {} : { total }),
          };
        }
        if (!user || (user.type !== "user" && user.type !== "application")) {
          return { results: [] };
        }
        const userTeamIds = await callerTeamIdsFor({
          user,
          rule: `${input.resourceType}.manage`,
        });
        const hasGlobalAccess = isRuleGranted({
          granted: user.accessRules ?? [],
          rule: `${input.resourceType}.manage`,
        });
        return {
          results: await searchPermitted({
            search: (limit) => resolver.search({ query: input.query, limit }),
            permit: (candidateIds) =>
              tupleStore.listAccessibleObjectIds({
                objectType: input.resourceType,
                candidateIds,
                userTeamIds,
                action: "share",
                hasGlobalAccess,
              }),
            limit: input.limit ?? 20,
          }),
        };
      } catch (error) {
        logger.error(
          `searchShareableResources failed for ${input.resourceType}: ${String(error)}`,
        );
        return { results: [] };
      }
    },
  );

  const listSubjectRelations = os.listSubjectRelations.handler(
    async ({ input, context }) => {
      await assertTeamVisible(context.user, input.teamId);
      const rows = await tupleStore.listSubjectRelations({
        teamId: input.teamId,
      });
      return {
        grants: rows.map((r) => ({
          objectType: r.objectType,
          objectId: r.objectId,
          relation: asRelation(r.relation),
        })),
      };
    },
  );

  const getTeamCoverage = os.getTeamCoverage.handler(
    async ({ input, context }) => {
      await assertTeamVisible(context.user, input.teamId);
      return tupleStore.listInheritedCoverage({ teamId: input.teamId });
    },
  );

  const getMyTeams = os.getMyTeams.handler(async ({ context }) => {
    const user = context.user;
    if (!user || (user.type !== "user" && user.type !== "application")) {
      return { teams: [], managedTeams: [] };
    }
    const isUser = user.type === "user";
    const teamTable = isUser ? schema.userTeam : schema.applicationTeam;
    const idCol = isUser
      ? schema.userTeam.userId
      : schema.applicationTeam.applicationId;
    const teamIdCol = isUser
      ? schema.userTeam.teamId
      : schema.applicationTeam.teamId;
    const rows = await internalDb
      .select({ id: schema.team.id, name: schema.team.name })
      .from(teamTable)
      .innerJoin(schema.team, eq(teamIdCol, schema.team.id))
      .where(eq(idCol, user.id));
    // Only users can manage teams (applications are members only).
    const managedTeams = isUser
      ? await internalDb
          .select({ id: schema.team.id, name: schema.team.name })
          .from(schema.teamManager)
          .innerJoin(schema.team, eq(schema.teamManager.teamId, schema.team.id))
          .where(eq(schema.teamManager.userId, user.id))
      : [];
    return { teams: rows, managedTeams };
  });

  const setCreateGrant = os.setCreateGrant.handler(async ({ input }) => {
    assertKnownResourceType(input.objectType);
    await refuseUnknownTeam(() =>
      tupleStore.setCreator({
        objectType: input.objectType,
        teamId: input.teamId,
        allowed: input.allowed,
        requireTeam: true,
      }),
    );
  });

  const getMyManagingTeams = os.getMyManagingTeams.handler(
    async ({ context, input }) => {
      const user = context.user;
      if (!user || (user.type !== "user" && user.type !== "application")) {
        return { teamIds: [] };
      }
      const resourceIds = [...new Set(input.resourceIds)];
      if (resourceIds.length === 0) return { teamIds: [] };

      const isUser = user.type === "user";
      const teamTable = isUser ? schema.userTeam : schema.applicationTeam;
      const idCol = isUser
        ? schema.userTeam.userId
        : schema.applicationTeam.applicationId;
      const teamIdCol = isUser
        ? schema.userTeam.teamId
        : schema.applicationTeam.teamId;
      const memberRows = await internalDb
        .select({ teamId: teamIdCol })
        .from(teamTable)
        .where(eq(idCol, user.id));
      const myTeamIds = memberRows.map((r) => r.teamId);
      if (myTeamIds.length === 0) return { teamIds: [] };

      // MANAGE relations (editor|owner) on these objects held by the caller's
      // teams. A team qualifies only if it manages EVERY requested object.
      const grants = await internalDb
        .select({
          teamId: schema.relationTuple.subjectId,
          objectId: schema.relationTuple.objectId,
        })
        .from(schema.relationTuple)
        .where(
          and(
            eq(schema.relationTuple.objectType, input.resourceType),
            inArray(schema.relationTuple.objectId, resourceIds),
            eq(schema.relationTuple.subjectType, "team"),
            inArray(schema.relationTuple.subjectId, myTeamIds),
            inArray(schema.relationTuple.relation, ["editor", "owner"]),
          ),
        );

      const byTeam = new Map<string, Set<string>>();
      for (const g of grants) {
        const set = byTeam.get(g.teamId) ?? new Set<string>();
        set.add(g.objectId);
        byTeam.set(g.teamId, set);
      }
      const teamIds = [...byTeam.entries()]
        .filter(([, set]) => set.size === resourceIds.length)
        .map(([teamId]) => teamId);
      return { teamIds };
    },
  );

  const listTeamCreateGrants = os.listTeamCreateGrants.handler(
    async ({ input, context }) => {
      await assertTeamVisible(context.user, input.teamId);
      const resourceTypes = await tupleStore.listCreateGrants({
        teamId: input.teamId,
      });
      return { resourceTypes };
    },
  );

  // The single definition of type-level create capability: does one of these
  // teams hold a `creator` grant on `objectType`? Consumed by the S2S
  // `hasCreateCapability` (which backs the `create.alsoAcceptCreatorOf` seam) and
  // by the frontend `canCreate` verdict, so both agree by construction.
  const teamsHoldCreatorGrant = async (
    objectType: string,
    userTeamIds: string[],
  ) => {
    const creatorTeamIds = await tupleStore.creatorTeamIds({
      objectType,
      userTeamIds,
    });
    return creatorTeamIds.length > 0;
  };

  // S2S: strictly the type-level `creator` capability for `objectType` (an
  // instance editor/owner grant does NOT count). Backs the middleware
  // `create.alsoAcceptCreatorOf` sibling gate.
  const hasCreateCapability = os.hasCreateCapability.handler(
    async ({ input }) => {
      const userTeamIds = await resolveUserTeamIds(
        input.userId,
        input.userType,
      );
      if (userTeamIds.length === 0) return { hasCapability: false };
      return {
        hasCapability: await teamsHoldCreatorGrant(
          input.objectType,
          userTeamIds,
        ),
      };
    },
  );

  // Frontend-facing mirror of the team-derived branch of `authorizeCreate`: does
  // the caller belong to a team that may create `objectType` — either via a
  // per-type `creator` grant (or a `creator` grant on any of `alsoAcceptCreatorOf`,
  // the sibling self-service seam), or (when `parentType` is given) by managing
  // at least one object of that parent type (the parent gate). The global-RBAC
  // path is intentionally NOT resolved here; the frontend ORs `useAccess(rule)`
  // with this. Anonymous callers and users with no teams get `false`.
  const canCreate = os.canCreate.handler(async ({ context, input }) => {
    const user = context.user;
    if (!user || (user.type !== "user" && user.type !== "application")) {
      return { allowed: false };
    }
    const userTeamIds = await resolveUserTeamIds(user.id, user.type);
    if (userTeamIds.length === 0) return { allowed: false };

    // Per-type create capability, then any sibling type whose creator grant
    // also authorizes (mirrors the backend `create.alsoAcceptCreatorOf`).
    const creatorTypes = [
      input.objectType,
      ...(input.alsoAcceptCreatorOf ?? []),
    ];
    for (const objectType of creatorTypes) {
      if (await teamsHoldCreatorGrant(objectType, userTeamIds)) {
        return { allowed: true };
      }
    }

    // Parent gate: a role satisfying the create rule's level on any object of
    // the parent type authorizes creating the child for it (e.g. Responder on a
    // system -> open an incident for it; Editor -> configuration).
    if (input.parentType) {
      const hasParentRole = await tupleStore.hasAnyTypeGrant({
        objectType: input.parentType,
        userTeamIds,
        action: input.parentAction ?? "manage",
      });
      if (hasParentRole) return { allowed: true };
    }

    return { allowed: false };
  });

  // The resource types the caller can create or manage any object of via a team
  // grant. Powers capability-aware nav/route gating (the frontend ORs the global
  // rule). Empty for anonymous callers and users with no teams.
  const myManageableTypes = os.myManageableTypes.handler(
    async ({ context }) => {
      const user = context.user;
      if (!user || (user.type !== "user" && user.type !== "application")) {
        return { types: [] };
      }
      const userTeamIds = await resolveUserTeamIds(user.id, user.type);
      if (userTeamIds.length === 0) return { types: [] };
      const types = await tupleStore.manageableTypesForTeams({ userTeamIds });
      return { types };
    },
  );

  // Every level in one answer, for the gate evaluator (`GatePrincipal`).
  const myTeamGrantTypes = os.myTeamGrantTypes.handler(async ({ context }) => {
    const user = context.user;
    if (!user || (user.type !== "user" && user.type !== "application")) {
      return { read: [], operate: [], manage: [], create: [] };
    }
    return tupleStore.grantTypesOfTeams({
      userTeamIds: await resolveUserTeamIds(user.id, user.type),
    });
  });

  // Sibling of `myManageableTypes` with a level and an object-grants-only switch.
  const myAccessibleTypes = os.myAccessibleTypes.handler(
    async ({ context, input }) => {
      const user = context.user;
      if (!user || (user.type !== "user" && user.type !== "application")) {
        return { types: [] };
      }
      const userTeamIds = await resolveUserTeamIds(user.id, user.type);
      const actions = [...new Set(input.actions)];
      if (userTeamIds.length === 0) {
        return input.actions === undefined
          ? { types: [] }
          : { types: [], byAction: Object.fromEntries(actions.map((action) => [action, []])) };
      }
      const typesAt = (action: typeof input.action) =>
        tupleStore.manageableTypesForTeams({
          userTeamIds,
          action,
          objectGrantsOnly: input.objectGrantsOnly,
        });
      const [types, ...perAction] = await Promise.all([
        typesAt(input.action),
        ...actions.map((action) => typesAt(action)),
      ]);
      if (input.actions === undefined) return { types };
      return {
        types,
        byAction: Object.fromEntries(actions.map((action, index) => [action, perAction[index]])),
      };
    },
  );

  // Frontend-facing mirror of the S2S `listAccessibleObjectIds`, resolved with
  // `hasGlobalAccess: false`: returns ONLY the team-derived subset of the given
  // ids the caller may act on. The frontend ORs the global-RBAC path on top, so
  // this deliberately does not resolve global manage here. Anonymous callers and
  // users with no teams get an empty set.
  const listMyAccessibleResources = os.listMyAccessibleResources.handler(
    async ({ context, input }) => {
      const user = context.user;
      if (!user || (user.type !== "user" && user.type !== "application")) {
        return { accessibleIds: [] };
      }
      const candidateIds = [...new Set(input.resourceIds)];
      if (candidateIds.length === 0) return { accessibleIds: [] };

      const userTeamIds = await callerTeamIdsFor({
        user,
        rule: `${input.objectType}.${input.action === "share" ? "manage" : input.action}`,
      });
      if (userTeamIds.length === 0) return { accessibleIds: [] };

      const accessibleIds = await tupleStore.listAccessibleObjectIds({
        objectType: input.objectType,
        candidateIds,
        userTeamIds,
        action: input.action,
        hasGlobalAccess: false,
      });
      return { accessibleIds };
    },
  );

  const authorizeCreate = os.authorizeCreate.handler(async ({ input }) => {
    const {
      userId,
      userType,
      objectType,
      requestedTeamId,
      hasGlobalManage,
      alreadyAuthorized,
    } = input;

    const memberTeamIds = new Set(await resolveUserTeamIds(userId, userType));

    // Global manage: create globally (no owner) or on behalf of any team.
    // Admin-created objects stay globally readable (not private).
    if (hasGlobalManage) {
      if (requestedTeamId) {
        const exists = await internalDb
          .select({ id: schema.team.id })
          .from(schema.team)
          .where(eq(schema.team.id, requestedTeamId))
          .limit(1);
        if (exists.length === 0) {
          throw new ORPCError("BAD_REQUEST", {
            message: noLongerExistsText({ thing: "team" }),
            data: { teamId: requestedTeamId },
          });
        }
        return { ownerTeamId: requestedTeamId, isPrivate: false };
      }
      return { ownerTeamId: null, isPrivate: false };
    }

    // Authorized by a parent gate (e.g. manage on the system an incident is
    // for): no per-type creator grant needed; resolve the owning team, which
    // must be one the caller belongs to.
    if (alreadyAuthorized) {
      if (requestedTeamId) {
        if (!memberTeamIds.has(requestedTeamId)) {
          throw new ORPCError("FORBIDDEN", {
            message: "You are not a member of the requested team.",
            data: { code: "RESOURCE_TEAM_FORBIDDEN", resourceType: objectType },
          });
        }
        return { ownerTeamId: requestedTeamId, isPrivate: false };
      }
      // A child type that INHERITS through its systems needs no owning team:
      // the creator's team already holds a role on the system(s) it is created
      // for, and that role flows to the new object, so it is reachable (and
      // editable at the role's level) without a direct grant. Naming a team
      // above still writes one. This is what removes the "choose an owning
      // team" friction for multi-team users.
      if (inheritance?.has(objectType)) {
        return { ownerTeamId: null, isPrivate: false };
      }
      // No team requested. A parent-gated creator has NO global manage (that
      // branch returned above), so an object with no owning team would be
      // UNEDITABLE by them afterwards (no team grant, no global rule). If the
      // caller belongs to teams, require an explicit owning team (auto-assign
      // when there is exactly one) so they retain manage on what they create.
      // Only a caller who belongs to NO team - i.e. reached the gate via a
      // GLOBAL parent rule, not team membership - may create a team-less,
      // globally-readable object.
      const ownableTeamIds = [...memberTeamIds];
      if (ownableTeamIds.length === 1) {
        return { ownerTeamId: ownableTeamIds[0], isPrivate: false };
      }
      if (ownableTeamIds.length > 1) {
        throw new ORPCError("BAD_REQUEST", {
          message: "Choose which team should own the new resource.",
          data: {
            code: "OWNER_TEAM_REQUIRED",
            resourceType: objectType,
            eligibleTeamIds: ownableTeamIds,
          },
        });
      }
      return { ownerTeamId: null, isPrivate: false };
    }

    // No global manage: only the caller's teams holding a `creator` grant for
    // this type may own a new object.
    const eligibleTeamIds = await tupleStore.creatorTeamIds({
      objectType,
      userTeamIds: [...memberTeamIds],
    });

    if (requestedTeamId) {
      if (!memberTeamIds.has(requestedTeamId)) {
        throw new ORPCError("FORBIDDEN", {
          message: "You are not a member of the requested team.",
          data: { code: "RESOURCE_TEAM_FORBIDDEN", resourceType: objectType },
        });
      }
      if (!eligibleTeamIds.includes(requestedTeamId)) {
        throw new ORPCError("FORBIDDEN", {
          message: "Your team is not permitted to create this resource type.",
          data: { code: "RESOURCE_CREATE_FORBIDDEN", resourceType: objectType },
        });
      }
      // Member-created object is MANAGED by the owning team but stays globally
      // readable by default (privacy is an explicit opt-in via setObjectPublic).
      return { ownerTeamId: requestedTeamId, isPrivate: false };
    }

    if (eligibleTeamIds.length === 0) {
      throw new ORPCError("FORBIDDEN", {
        message: "You do not have permission to create this resource.",
        data: { code: "RESOURCE_CREATE_FORBIDDEN", resourceType: objectType },
      });
    }
    if (eligibleTeamIds.length > 1) {
      throw new ORPCError("BAD_REQUEST", {
        message: "Choose which team should own the new resource.",
        data: {
          code: "OWNER_TEAM_REQUIRED",
          resourceType: objectType,
          eligibleTeamIds,
        },
      });
    }
    return { ownerTeamId: eligibleTeamIds[0], isPrivate: false };
  });

  const setOwner = os.setOwner.handler(async ({ input, context }) => {
    // The store writes the `public` marker unless the object is private; a
    // freshly-created object is globally readable by default (isPrivate=false).
    await tupleStore.setOwner({
      objectType: input.objectType,
      objectId: input.objectId,
      teamId: input.teamId,
      isPublic: !(input.isPrivate ?? false),
    });
    // A team's read set (team notification channels) changed with its grants.
    await authCache.invalidateTeamReadable();
    await context.emitHook({
      hook: authGrantHooks.teamGrantsChanged,
      payload: {
        teamIds: [input.teamId],
        objectType: input.objectType,
        objectIds: [input.objectId],
      },
    });
    // Only a private create writes the privacy marker.
    if (input.isPrivate) {
      await invalidatePrivacyOf(input.objectType);
    }
  });

  /**
   * The key scope of a strategy plugin's login throttle: the id of the strategy
   * it contributed (so existing lockouts keep counting), else its plugin id.
   */
  const throttleScopeOf = ({ pluginId }: { pluginId: string }): string =>
    strategyRegistry.ownedBy({ pluginId })[0]?.id ?? pluginId;

  const getOwnStrategyConfig = os.getOwnStrategyConfig.handler(
    async ({ input, context }) => {
      if (context.user?.type !== "service") {
        throw new ORPCError("UNAUTHORIZED", {
          message: "This endpoint is only callable by services.",
        });
      }

      const callerPluginId = callerPluginIdOf(context.user);
      const owned = strategyRegistry.ownedBy({ pluginId: callerPluginId });
      const requestedId = input?.strategyId;
      const strategy = requestedId
        ? owned.find((s) => s.id === requestedId)
        : owned.length === 1
          ? owned[0]
          : undefined;

      if (!strategy) {
        throw notFound({
          what: "Strategy",
          message:
            owned.length > 1 && !requestedId
              ? `Plugin ${callerPluginId} registered ${owned.length} strategies; pass strategyId.`
              : `No strategy found for plugin ${callerPluginId}${requestedId ? ` and id ${requestedId}` : ""}`,
        });
      }

      // Load full (non-redacted) config from ConfigService
      // These configurations are stored in the auth-backend's scope
      const config = await configService.get({ id: strategy.id, config: strategy.config });

      // Never set up: nobody can sign in with it, whatever the switch says.
      if (!config) return { config: {}, enabled: false };

      // The admin's enable toggle: strategies MUST refuse to mint sessions
      // when disabled. Same resolution as the login page (`getEnabledStrategies`)
      // so a strategy offered there is exactly a strategy allowed to log in.
      const enabled = await getStrategyEnabled({ strategy, configService });

      return { config: config as Record<string, unknown>, enabled };
    },
  );

  // ==========================================================================
  // STRATEGY LOGIN THROTTLE + ONE-TIME IDS (service-only, auth-* plugins)
  // ==========================================================================

  const checkLoginThrottle = os.checkLoginThrottle.handler(
    async ({ input, context }) => {
      const pluginId = callerPluginIdOf(context.user);
      const allowed = await isLoginAllowed({
        db: internalDb,
        key: loginThrottleKey({
          strategyId: throttleScopeOf({ pluginId }),
          subject: input.subject,
        }),
      });
      return { allowed };
    },
  );

  const recordLoginFailure = os.recordLoginFailure.handler(
    async ({ input, context }) => {
      const pluginId = callerPluginIdOf(context.user);
      const allowed = await recordLoginFailureRow({
        db: internalDb,
        key: loginThrottleKey({
          strategyId: throttleScopeOf({ pluginId }),
          subject: input.subject,
        }),
      });
      return { allowed };
    },
  );

  const reserveLoginAttempt = os.reserveLoginAttempt.handler(
    async ({ input, context }) => {
      const pluginId = callerPluginIdOf(context.user);
      const allowed = await reserveLoginAttemptRow({
        db: internalDb,
        key: loginThrottleKey({
          strategyId: throttleScopeOf({ pluginId }),
          subject: input.subject,
        }),
      });
      return { allowed };
    },
  );

  const releaseLoginAttempt = os.releaseLoginAttempt.handler(
    async ({ input, context }) => {
      const pluginId = callerPluginIdOf(context.user);
      await releaseLoginAttemptRow({
        db: internalDb,
        key: loginThrottleKey({
          strategyId: throttleScopeOf({ pluginId }),
          subject: input.subject,
        }),
      });
    },
  );

  const consumeOneTimeId = os.consumeOneTimeId.handler(
    async ({ input, context }) => {
      const pluginId = servicePluginIdOf(context.user);
      return consumeOneTimeIdRow({
        db: internalDb,
        key: `${pluginId}:${input.id}`,
        expiresAt: input.expiresAt,
      });
    },
  );

  // ==========================================================================
  // SESSIONS & CONNECTED APPS
  // ==========================================================================

  // Self-service: the subject is ALWAYS the caller (`context.user.id`), never
  // an input field, so no input can reach another account.
  const listMySessions = os.listMySessions.handler(async ({ context }) => {
    const user = requireRealUser(context.user);
    const currentSessionId = await resolveCurrentSessionId(
      context.requestHeaders,
    );
    return {
      sessions: await accountSessions.list({
        userId: user.id,
        currentSessionId,
      }),
    };
  });

  const revokeMySession = os.revokeMySession.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const revoked = await revokeAccountSession({
        accountSessions,
        authCache,
        userId: user.id,
        kind: input.kind,
        id: input.id,
      });
      return { revoked };
    },
  );

  const revokeAllMyOtherSessions = os.revokeAllMyOtherSessions.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const exceptSessionId = await resolveCurrentSessionId(
        context.requestHeaders,
      );
      return signOutEverywhere({
        accountSessions,
        authCache,
        userId: user.id,
        exceptSessionId,
        includeOAuthClients: input.includeOAuthClients,
      });
    },
  );

  // Personal access tokens: the subject is ALWAYS the caller.
  const createPersonalAccessToken = os.createPersonalAccessToken.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const verdict = canMintPersonalAccessToken({ user });
      if (!verdict.allowed) {
        throw new ORPCError("FORBIDDEN", { message: verdict.message });
      }
      let created: Awaited<ReturnType<typeof patStore.create>>;
      try {
        created = await patStore.create({
          userId: user.id,
          name: input.name,
          expiresInDays: input.expiresInDays,
        });
      } catch (error) {
        throw new ORPCError("CONFLICT", { message: extractErrorMessage(error) });
      }
      const { personalAccessToken: token } = created;
      logger.info("Personal access token created", {
        userId: user.id,
        tokenId: token.id,
        prefix: token.prefix,
      });
      await context.emitHook({
        hook: authAuditHooks.personalAccessTokenChanged,
        payload: {
          action: "created",
          tokenId: token.id,
          userId: user.id,
          name: token.name,
          prefix: token.prefix,
          expiresAt: token.expiresAt.toISOString(),
        },
      });
      return created;
    },
  );

  const listPersonalAccessTokens = os.listPersonalAccessTokens.handler(
    async ({ context }) => {
      const user = requireRealUser(context.user);
      return { tokens: await patStore.list({ userId: user.id }) };
    },
  );

  const revokePersonalAccessToken = os.revokePersonalAccessToken.handler(
    async ({ input, context }) => {
      const user = requireRealUser(context.user);
      const tokens = await patStore.list({ userId: user.id });
      const target = tokens.find((t) => t.id === input.id);
      const revoked = await patStore.revoke({ userId: user.id, id: input.id });
      if (revoked && target) {
        logger.info("Personal access token revoked", {
          userId: user.id,
          tokenId: target.id,
          prefix: target.prefix,
        });
        await context.emitHook({
          hook: authAuditHooks.personalAccessTokenChanged,
          payload: {
            action: "revoked",
            tokenId: target.id,
            userId: user.id,
            name: target.name,
            prefix: target.prefix,
            expiresAt: target.expiresAt.toISOString(),
          },
        });
      }
      return { revoked };
    },
  );

  // Admin (users.manage, enforced by the contract): the subject is the input.
  const listUserSessions = os.listUserSessions.handler(
    async ({ input, context }) => {
      const currentSessionId = await resolveCurrentSessionId(
        context.requestHeaders,
      );
      return {
        sessions: await accountSessions.list({
          userId: input.userId,
          currentSessionId,
        }),
      };
    },
  );

  /** An administrator took a connected app away from somebody else. */
  const auditRevokedApps = async ({
    actorId,
    userId,
    details,
  }: {
    actorId: string;
    userId: string;
    details: Record<string, unknown>;
  }): Promise<void> => {
    if (actorId === userId) return;
    await recordIdentityAudit({
      runner: internalDb,
      actorId,
      action: "user-access-revoked",
      targetUserId: userId,
      details,
    });
  };

  const revokeUserSession = os.revokeUserSession.handler(async ({ input, context }) => {
    const revoked = await revokeAccountSession({
      accountSessions,
      authCache,
      userId: input.userId,
      kind: input.kind,
      id: input.id,
    });
    if (revoked && input.kind === "oauth-client") {
      await auditRevokedApps({
        actorId: requireRealUser(context.user).id,
        userId: input.userId,
        details: { oauthClientId: input.id },
      });
    }
    return { revoked };
  });

  const revokeAllUserSessions = os.revokeAllUserSessions.handler(
    async ({ input, context }) => {
      // An admin signing THEMSELVES out everywhere keeps the session they
      // are using; for anyone else every session goes.
      const caller = requireRealUser(context.user);
      const exceptSessionId =
        caller.id === input.userId
          ? await resolveCurrentSessionId(context.requestHeaders)
          : undefined;
      const result = await signOutEverywhere({
        accountSessions,
        authCache,
        userId: input.userId,
        exceptSessionId,
        includeOAuthClients: input.includeOAuthClients,
      });
      if (result.revokedOAuthClients > 0) {
        await auditRevokedApps({
          actorId: caller.id,
          userId: input.userId,
          details: { oauthClients: result.revokedOAuthClients },
        });
      }
      return result;
    },
  );

  const listOAuthClientsHandler = os.listOAuthClients.handler(async () => ({
    clients: await accountSessions.listOAuthClients(),
  }));

  const deleteOAuthClientHandler = os.deleteOAuthClient.handler(
    async ({ input }) => ({
      deleted: await accountSessions.deleteOAuthClient({
        clientId: input.clientId,
      }),
    }),
  );

  const explainAccessImpl = createExplainAccess({
    db: internalDb,
    tupleStore,
    getCapabilities,
    getAccessRuleTitle: (ruleId) =>
      accessRuleRegistry.getAccessRules().find((r) => r.id === ruleId)
        ?.description,
    resourceResolverRegistry,
    resolveProcedure: sessionDeps.resolveProcedure,
    getResourceKindLabel: (resourceType) =>
      resolveOptionalText(
        accessRuleRegistry
          .getResourceKinds?.()
          .find((k) => k.resourceType === resourceType)?.label,
      ),
  });
  const explainAccess = os.explainAccess.handler(async ({ input, context }) =>
    explainAccessImpl({ input, caller: context.user }),
  );

  return os.router({
    explainAccess,
    createPersonalAccessToken,
    listPersonalAccessTokens,
    revokePersonalAccessToken,
    listMySessions,
    revokeMySession,
    revokeAllMyOtherSessions,
    listUserSessions,
    revokeUserSession,
    revokeAllUserSessions,
    listOAuthClients: listOAuthClientsHandler,
    deleteOAuthClient: deleteOAuthClientHandler,
    getEnabledStrategies,
    getMyAccessRules: accessRulesHandler,
    getUsers,
    searchUsers,
    deleteUser,
    setUserDisabled,
    listUserAccessTokens,
    revokeUserAccessTokens,
    getRoles,
    getCapabilities: getCapabilitiesHandler,
    previewRoleChange,
    getAccessRules,
    getReplacedRoles,
    createCustomRole,
    updateCustomRole,
    deleteRole,
    updateUserRoles,
    getStrategies,
    updateStrategy,
    testStrategy,
    reloadAuth,
    getRegistrationStatus,
    getMcpWriteToolsPolicy,
    getMcpConnectionInfo,
    getOnboardingStatus,
    completeOnboarding,
    validateResetToken,
    getCurrentUserProfile,
    updateCurrentUser,
    getAnonymousAccessRules,
    getUserById,
    listUserIdentityFacts,
    filterUsersByAccessRule,
    listUsersWithAccessRule,
    hasPeopleFromBeforeAccessModel,
    findUserByEmail,
    upsertExternalUser,
    bindLinkIntent,
    listMySignInMethods,
    createLinkIntent,
    markEmailVerified,
    listAccountLinkRequests,
    decideAccountLinkRequests,
    getIdentityAuditLog,
    grantApplicationRules,
    recordIdentityAuditEvent,
    createSession,
    getPendingLinkByCode,
    sendLinkCode,
    confirmLinkCode,
    getMyLinkRequest,
    reportLinkRequestNotMe,
    createCredentialUser,
    getApplications,
    createApplication,
    updateApplication,
    getApplicationUsage,
    deleteApplication,
    regenerateApplicationSecret,
    enrichApplicationPrincipal,
    enrichUserPrincipal,
    getBindableApplications,
    getOwnStrategyConfig,
    checkLoginThrottle,
    recordLoginFailure,
    reserveLoginAttempt,
    releaseLoginAttempt,
    consumeOneTimeId,
    // Teams
    getTeams,
    getTeam,
    createTeam,
    updateTeam,
    deleteTeam,
    addUserToTeam,
    removeUserFromTeam,
    addApplicationToTeam,
    removeApplicationFromTeam,
    addTeamManager,
    removeTeamManager,
    listObjectRelations,
    listObjectRelationsBulk,
    writeRelation,
    removeRelation,
    setObjectPublic,
    canManageObjectAccess,
    check,
    listAccessibleObjectIds,
    resolveReadScope,
    listObjectsForTeams,
    getObjectOwners,
    listPrivateObjectIds,
    keepChildrenPrivate,
    deleteObjectRelations,
    hasAnyTypeGrant,
    isTeamManager,
    isManagerOfTeam,
    filterTeamReadable,
    filterTeamsVouchedByManagers,
    getResourceKinds,
    resolveResourceNames,
    searchResources,
    pickResources,
    searchShareableResources,
    listSubjectRelations,
    getTeamCoverage,
    getMyTeams,
    getMyManagingTeams,
    setCreateGrant,
    listTeamCreateGrants,
    canCreate,
    myManageableTypes,
    myTeamGrantTypes,
    myAccessibleTypes,
    listMyAccessibleResources,
    hasCreateCapability,
    authorizeCreate,
    setOwner,
  });
};
