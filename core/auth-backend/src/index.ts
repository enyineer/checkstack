import { ORPCError } from "@orpc/server";
import { upgradeNoticeExtensionPoint } from "@checkstack/updates-backend-api";
import { authUpgradeNotices } from "./upgrade-notices";
import { legacyApi } from "./legacy-api";
import { mcp } from "@better-auth/mcp";
import { aiGuidanceExtensionPoint, aiToolExtensionPoint } from "@checkstack/ai-backend-api";
import { buildAuthGuidance } from "./ai/guidance";
import { createProposeRoleTool } from "./ai/propose-role-tool";
import { buildMcpProviderOptions, mcpUnavailableReason } from "./mcp-provider-options";
import { betterAuth } from "better-auth";
import type { BetterAuthPlugin } from "better-auth/types";
import * as socialProviderFactories from "better-auth/social-providers";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { genericOAuth, jwt } from "better-auth/plugins";
import { z } from "zod";
import {
  createBackendPlugin,
  coreServices,
  coreHooks,
  runOnce,
  type EmitHookFn,
  configRegistryValidatorExtensionPoint,
  type CapabilityRegistryService,
} from "@checkstack/backend-api";
import { createAuthConfigValidator } from "./config-registry-validator";
import {
  pluginMetadata,
  authCapabilities,
  authAccess,
  authContract,
  authRoutes,
  accessSettingsPage,
  apiTokensSettingsPage,
  profileSettingsPage,
  signInSettingsPage,
  aiToolsSettingsPage,
  mcpOAuthSettings,
  type McpWriteToolsPolicy,
  registrationSettings,
} from "@checkstack/auth-common";
import { NotificationApi } from "@checkstack/notification-common";
import { usageMetricsExtensionPoint } from "@checkstack/usage-reporting-backend-api";
import { count as usageCount } from "drizzle-orm";
import * as schema from "./schema";
import { seedDevPersonas } from "./dev-persona-seed";
import { eq } from "drizzle-orm";
import { SafeDatabase, withScopedTransaction } from "@checkstack/backend-api";
import { BetterAuthOptions, User } from "better-auth/types";
import { verifyPassword } from "better-auth/crypto";
import {
  enrichUser,
  enrichApplicationPrincipal,
  readEnrichedUser,
} from "./utils/user";
import { createAuthRouter } from "./router";
import { settleRegistration } from "./settle-registration";
import { SESSION_COOKIE_CACHE_MAX_AGE_SECONDS } from "./account-sessions";
import { resolveLiveBrowserSession } from "./browser-session-guard";
import { createAuthStrategyRegistry } from "./strategy-registry";
import { DEFAULT_ROLE_ID } from "./role-ids";
import { runRoleModelConversion } from "./role-conversion-runner";
import { RoleMembershipStore } from "./role-membership-store";
import { seedSystemRoles, syncAccessRulesToDb } from "./access-rule-sync";
import { carryOverRenamedPluginAccess } from "./renamed-plugins";
import { selectAccessRulesToRemove } from "./plugin-access-rule-cleanup";
import { createAuthCache, type AuthCache } from "./auth-cache";
import { createConsentGuardPlugin, UNUSED_OAUTH_PATHS } from "./consent-guard";
import {
  assertAccountEnabled,
  createDisabledAccountPlugin,
  isUserDisabled,
} from "./disabled-accounts";
import { createPasswordReset } from "./password-reset";
import { createSocialLinkingHooks } from "./social-account-linking";
import { createLinkByCodeService } from "./link-by-code";
import { createLinkCodeChannelRegistry } from "./link-code-channels";
import { createApplicationUsageRegistry } from "./application-usage";
import {
  authStrategyExtensionPoint,
  linkCodeChannelExtensionPoint,
  applicationUsageExtensionPoint,
  CLIENT_IP_HEADER,
  clientIpForLimits,
  trustedProxyHopsFromEnv,
  type AuthStrategy,
} from "@checkstack/auth-backend-api";
import { buildOAuthProviders } from "./oauth-providers";
import { getStrategyEnabled } from "./strategy-enabled";
import { strategySearchKeywords } from "./strategy-keywords";
import {
  narrowedPrincipalFromSession,
  introspectOpaqueToken,
  opaqueBearerToken,
  hashOAuthToken,
} from "./oauth-branch";
import { checkRateLimit } from "./rate-limit";
import {
  createBetterAuthRateLimitStore,
  pruneExpiredBetterAuthRateLimits,
} from "./better-auth-rate-limit-store";
import { searchProviderExtensionPoint } from "@checkstack/command-backend-api";
import { resolveRoute, resolveText, countLabel, extractErrorMessage, type ProcedureWithMeta, flattenAccessRules } from "@checkstack/common";
import { safeSecretEquals } from "./utils/secret-compare";
import {
  createPersonalAccessTokenStore,
  parsePersonalAccessToken,
  shouldTouchLastUsed,
  toPersonalAccessTokenPrincipal,
  verifyPersonalAccessToken,
} from "./personal-access-tokens";
import {
  releaseLoginAttempt,
  reserveLoginAttempt,
  pruneExpiredRateLimitRows,
} from "./login-throttle";
import { createEmailSignInThrottlePlugin } from "./email-sign-in-throttle";
import { pruneExpiredOneTimeIds } from "./one-time-id-store";
import { authInternalHooks } from "./hooks";
import { createOrphanSweepStore, sweepOrphanGrants } from "./orphan-grants";
import { orphanGrantSweepJob, rateLimitPruneJob } from "./jobs";
import { selfServiceUserCreationRefusal } from "./user-create-guard";
import { changedAuthSettingKeys } from "./auth-settings-diff";
import { hostServices, type PluginIntrospection } from "@checkstack/backend-api/host";

// Periodic prune of expired `better_auth_rate_limit` rows. The limiter's
// `consume()` operation never deletes, so the table grows one row per distinct
// brute-force key forever. We schedule a recurring queue job (work-queue
// consumer group) that runs the idempotent DELETE; a single consumer per fire
// runs it, and the DELETE is shared-DB so even a duplicate fire is harmless.
/**
 * Root `/.well-known/*` discovery documents served by better-auth's OAuth
 * provider + MCP plugins (see the registration in `init`).
 */
const OAUTH_DISCOVERY_WELL_KNOWN_PATHS = [
  "oauth-protected-resource",
  "oauth-authorization-server",
  "openid-configuration",
] as const;

const ORPHAN_SWEEP_LOCK_KEY = "auth.orphan-grant-sweep";

/**
 * Safety-net interval for converging this pod's better-auth instance with the
 * shared auth settings (strategies, registration, MCP). The primary mechanism
 * is the `auth.config.changed` broadcast hook; this poll only catches a missed
 * broadcast. It rebuilds ONLY when the settings fingerprint changed.
 */
const AUTH_SETTINGS_RECONCILE_INTERVAL_MS = 60_000;

/**
 * Hand better-auth the client IP in a header we ALWAYS overwrite (a value the
 * client sent is discarded). See `client-ip.ts` for how it is chosen.
 */
function withClientIp(incoming: Request): Request {
  const headers = new Headers(incoming.headers);
  const clientIp = clientIpForLimits({
    headers: incoming.headers,
    trustedProxyHops: trustedProxyHopsFromEnv(),
  });
  if (clientIp) headers.set(CLIENT_IP_HEADER, clientIp);
  else headers.delete(CLIENT_IP_HEADER);
  return new Request(incoming, { headers });
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    let auth: ReturnType<typeof betterAuth> | undefined;
    // Whether the MCP / OAuth AS is enabled in the auth instance currently
    // built on this pod. Set by every (re)build from the shared `ai.mcp-oauth`
    // config, so it follows the same cross-pod reload as the plugins it gates.
    // Disabling MCP must also stop already-issued OAuth tokens, not only new
    // sign-ins, so the bearer branch below checks it.
    let mcpOAuthEnabled = false;
    // The administrator's limit on what connected apps may change. Read from
    // shared config for every token request, so lowering it applies on every pod
    // at once. Set in `init`.
    let readWriteToolsCeiling:
      | (() => Promise<McpWriteToolsPolicy>)
      | undefined;
    let db: SafeDatabase<typeof schema> | undefined;
    // Shared auth read-path cache (user->roles, role->rules, anon invalidation).
    // Set during init once the CacheManager is available; the `validate` closure
    // and the RoleMembershipStore instances read it from here.
    let authCache: AuthCache | undefined;
    /** Runs the orphan grant sweep on at most one pod (set in `init`). */
    let runOrphanGrantSweep: (() => Promise<void>) | undefined;

    // A strategy's `dispose` failure is logged once the logger exists (init).
    let reportDisposeError: ((args: { id: string; error: unknown }) => void) | undefined;
    // Owned registry: a duplicate id throws naming both plugins; an id must be
    // qualified by its plugin (the four built-ins keep their persisted ids);
    // an uninstalled plugin's strategy is removed and disposed.
    const strategyStore = createAuthStrategyRegistry({
      onDisposeError: (args) => reportDisposeError?.(args),
    });
    /** The registered strategies, in registration order. */
    const strategies = (): AuthStrategy<unknown>[] => strategyStore.list();

    // Cross-pod auth reload plumbing. `localInstanceId` only identifies THIS
    // process so it can skip its own broadcast; it is never shared truth.
    const localInstanceId = crypto.randomUUID();
    let emitHookRef: EmitHookFn | undefined;
    let reconcileAuth: (() => Promise<void>) | undefined;

    // The loaded plugin set (rules, capabilities, resource kinds), resolved from
    // `hostServices.pluginIntrospection` in `init`; every read is at request time.
    let introspection: PluginIntrospection | undefined;
    let capabilityService: CapabilityRegistryService | undefined;
    const capabilityRegistry = (): CapabilityRegistryService => {
      if (!capabilityService) {
        throw new Error("The capability registry is available from init onward.");
      }
      return capabilityService;
    };
    const pluginIntrospection = (): PluginIntrospection => {
      if (!introspection) {
        throw new Error("Plugin introspection is available from init onward.");
      }
      return introspection;
    };

    // The capability registry: identical on every pod for one version. Presets
    // and capability-based roles resolve their rules against it.
    const getCapabilities = () => capabilityRegistry().getAll();

    // Access rule registry - gets all access rules from PluginManager, annotated
    // with `anonymousUsable` (whether a `public` procedure actually requires the
    // rule) so the role editor can guard anonymous-role grants.
    const accessRuleRegistry = {
      getAccessRules: () => {
        const usable = new Set(
          pluginIntrospection().getAnonymousUsableAccessRuleIds(),
        );
        return pluginIntrospection().getAllAccessRules().map((rule) => ({
          ...rule,
          anonymousUsable: usable.has(rule.id),
        }));
      },
      getResourceKinds: () => pluginIntrospection().getResourceKinds(),
      getCapabilities,
    };

    env.registerAccessRules(flattenAccessRules(authAccess));
    env.registerCapabilities(Object.values(authCapabilities));

    // Delivery of link codes ("Send me a code" on the waiting page) to a
    // user's confirmed channels, contributed by notification-backend.
    const linkCodeChannels = createLinkCodeChannelRegistry();
    env.registerExtensionPoint({
      ref: linkCodeChannelExtensionPoint,
      create: ({ plugin }) => ({
      register: (provider) => linkCodeChannels.register({ provider, owner: plugin }),
    }),
    });

    const applicationUsage = createApplicationUsageRegistry();
    env.registerExtensionPoint({
      ref: applicationUsageExtensionPoint,
      create: ({ plugin }) => ({
        register: (contributor) =>
          applicationUsage.register({ contributor, owner: plugin }),
      }),
    });

    env.registerExtensionPoint({
      ref: authStrategyExtensionPoint,
      create: ({ plugin }) => ({
      register: (strategy) =>
        strategyStore.register({ strategy, owner: plugin }),
    }),
    });

    // Helper to fetch access rules
    const enrichUserLocal = async (user: User) => {
      // Not initialized yet: a raw better-auth user carries no roles, so it is
      // never handed out as an authenticated principal.
      if (!db || !authCache) return;
      return enrichUser({ user, db, authCache, getCapabilities });
    };

    // 2. Register Authentication Strategy (used by Core AuthService)
    env.registerService({
      ref: hostServices.requestAuthenticator,
      impl: {
      validate: async (request: Request) => {
        if (!db || !authCache) {
          return; // Not initialized yet
        }

        // Check for API key authentication (Bearer ck_<appId>_<secret>)
        const authHeader = request.headers.get("authorization");
        if (authHeader?.startsWith("Bearer ck_")) {
          const token = authHeader.slice(7); // Remove "Bearer "
          const parts = token.split("_");
          // Token format: ck_<uuid>_<secret>
          // Split: ["ck", "uuid-with-dashes", "secret"]
          // UUID has dashes, so we need to handle properly
          if (parts.length >= 3 && parts[0] === "ck") {
            // The UUID is parts[1] and potentially includes more parts if UUID has dashes
            // For a UUID like "abc-def-ghi", after "ck_", we get the rest split by _
            // Safer approach: find the application ID by parsing
            // Token format: ck_<uuid>_<secret>
            // Parse using the known ck_ prefix and structured delimiter
            const tokenWithoutPrefix = token.slice(3); // Remove "ck_"
            // Find the last underscore: UUID may contain dashes but not underscores
            // UUID is always 36 chars (8-4-4-4-12 with dashes)
            const separatorIndex = tokenWithoutPrefix.indexOf("_", 36);
            if (separatorIndex === -1) return; // Malformed token
            const applicationId = tokenWithoutPrefix.slice(0, separatorIndex);
            const secret = tokenWithoutPrefix.slice(separatorIndex + 1);

            if (applicationId && secret) {
              // Look up application
              const apps = await db
                .select()
                .from(schema.application)
                .where(eq(schema.application.id, applicationId))
                .limit(1);

              if (apps.length > 0) {
                const app = apps[0];
                // Verify secret using bcrypt
                const isValid = await verifyPassword({
                  hash: app.secretHash,
                  password: secret,
                });

                if (isValid) {
                  // Update lastUsedAt timestamp (fire-and-forget)
                  db.update(schema.application)
                    .set({ lastUsedAt: new Date() })
                    .where(eq(schema.application.id, applicationId))
                    .execute()
                    .catch(() => {
                      // Ignore errors from lastUsedAt update
                    });

                  // Resolve roles, access rules, and teams via the shared
                  // helper (same path as the app-principal token branch).
                  const enriched = await enrichApplicationPrincipal(
                    applicationId,
                    db,
                    getCapabilities,
                  );
                  if (!enriched) return;

                  // Return ApplicationUser
                  return {
                    type: "application" as const,
                    id: enriched.id,
                    name: enriched.name,
                    roles: enriched.roles,
                    accessRules: enriched.accessRules,
                    teamIds: enriched.teamIds,
                  };
                }
              }
            }
          }
          return; // Invalid API key
        }

        // Personal access token branch (Bearer ckpat_<id>_<secret>). Checked
        // BEFORE the opaque-bearer branch and regardless of the MCP toggle: a
        // PAT is a first-class API credential. The principal is the OWNER's
        // live enrichment (never more than the owner holds right now).
        const pat = parsePersonalAccessToken({ authorization: authHeader });
        if (pat) {
          const patStore = createPersonalAccessTokenStore({ db });
          const row = await patStore.findForAuth({ id: pat.id });
          if (!row) return;
          const now = new Date();
          const verdict = verifyPersonalAccessToken({
            row,
            secret: pat.secret,
            now,
          });
          if (!verdict.ok) return;
          const owners = await db
            .select()
            .from(schema.user)
            .where(eq(schema.user.id, row.userId))
            .limit(1);
          if (owners.length === 0) return;
          if (shouldTouchLastUsed({ lastUsedAt: row.lastUsedAt, now })) {
            patStore.touchLastUsed({ id: row.id }).catch(() => {
              // lastUsedAt is informational; never fail the request on it.
            });
          }
          const owner = await readEnrichedUser({
            user: owners[0],
            runner: db,
            authCache,
            getCapabilities,
          });
          return owner && toPersonalAccessTokenPrincipal({ owner, tokenId: row.id });
        }

        // Bearer OAuth-access-token branch (AI platform MCP / OAuth AS).
        //
        // Tokens are OPAQUE (decision §11): introspect the token against the
        // OAuth Provider-owned token table, then build a principal whose access
        // rules are the token's GRANTED scopes intersected with the bound
        // user's LIVE access rules. Narrow-only, re-evaluated live every call.
        // autoAuthMiddleware remains the single enforcement point; this branch
        // only PRODUCES the narrowed principal. A miss falls through to session.
        // Skipped entirely while the MCP server is disabled: issued tokens stay
        // in the table but authenticate nothing until it is enabled again.
        const opaqueToken = mcpOAuthEnabled
          ? opaqueBearerToken(request)
          : undefined;
        if (opaqueToken) {
          // Capture the guarded `authCache` as a const so its non-undefined
          // narrowing carries into the transaction closure below (a `let` from
          // the outer scope would widen back inside a nested function).
          const resolvedAuthCache = authCache;
          // Fail closed: a limit that cannot be read allows no changes.
          const writeCeiling = await (
            readWriteToolsCeiling?.() ?? Promise.resolve("none" as const)
          ).catch(() => "none" as const);
          // introspect -> user -> enrich -> access-rule catalog are all pure
          // DB reads, so run the whole branch under a single scoped transaction
          // (one `SET LOCAL search_path`), threading the same `tx` down into
          // `readEnrichedUser`. The enrich reads are cache-first, so on a hit
          // they touch neither the tx nor the DB.
          const narrowed = await withScopedTransaction({
            db,
            run: async (tx) => {
              const session = await introspectOpaqueToken({
                db: tx,
                token: opaqueToken,
              });
              if (!session) return;
              const userRow = await tx
                .select()
                .from(schema.user)
                .where(eq(schema.user.id, session.userId))
                .limit(1);
              if (userRow.length === 0) return;
              const base = await readEnrichedUser({
                user: userRow[0],
                runner: tx,
                authCache: resolvedAuthCache,
                getCapabilities,
              });
              if (!base) return;
              const catalogRows = await tx
                .select({ id: schema.accessRule.id })
                .from(schema.accessRule);
              return narrowedPrincipalFromSession({
                session,
                principal: { base, catalog: catalogRows.map((r) => r.id) },
                writeCeiling,
              });
            },
          });
          if (narrowed) return narrowed;
        }

        // Fall back to session-based authentication (better-auth)
        if (!auth) {
          return; // Not initialized yet
        }

        const betterAuthInstance = auth;
        const session = await resolveLiveBrowserSession({
          getSession: (options) =>
            betterAuthInstance.api.getSession({ headers: request.headers, ...options }),
          // A session revoked on any pod is rejected even while Better Auth
          // would still serve it from the signed cookie cache.
          isSessionRevoked: (sessionId) =>
            authCache?.isSessionRevoked(sessionId) ?? Promise.resolve(false),
        });
        if (!session) return;
        return enrichUserLocal(session.user);
      },
    },
    });

    // 3. Register Init logic
    // The auth-settings reconcile poller (started in init). Stopping it on a
    // graceful shutdown keeps a tick from reloading better-auth while the
    // database is closing. Idempotent: shared by the shutdown hook and the
    // plugin removal cleanup.
    let reconcileTimer: ReturnType<typeof setInterval> | undefined;
    const stopAuthReconcile = runOnce(async () => {
      if (reconcileTimer) clearInterval(reconcileTimer);
      reconcileTimer = undefined;
    });
    env.registerShutdownHook({
      name: "stop-auth-settings-reconcile",
      run: stopAuthReconcile,
    });
    env.registerCleanup({ name: "stop-auth-settings-reconcile", run: stopAuthReconcile });

    env.registerInit({
      clients: { notification: NotificationApi },
      schema,
      deps: {
        database: coreServices.database,
        rpc: coreServices.rpc,
        logger: coreServices.logger,
        auth: coreServices.auth,
        config: coreServices.config,
        settings: coreServices.settings,
        resourceResolverRegistry: hostServices.resourceResolverRegistry,
        pluginIntrospection: hostServices.pluginIntrospection,
        capabilities: coreServices.capabilities,
        cacheManager: coreServices.cacheManager,
        contractRegistry: hostServices.contractRegistry,
        advisoryLock: coreServices.advisoryLock,
        verification: coreServices.verification,
      },
      init: async ({ clients,
        database,
        rpc,
        logger,
        auth: _auth,
        config,
        settings,
        resourceResolverRegistry,
        pluginIntrospection: introspectionService,
        capabilities: capabilitiesService,
        cacheManager,
        contractRegistry,
        advisoryLock,
        verification,
      }) => {
        introspection = introspectionService;
        capabilityService = capabilitiesService;
        reportDisposeError = ({ id, error }) =>
          logger.warn(
            `Sign-in method ${id}: dispose failed: ${extractErrorMessage(error)}`,
          );
        // Opt-in anonymous usage reporting: contribute bucketed sizes (see
        // usage-reporting-backend). Inert unless an admin opted in.
        const usageMetrics = env.getExtensionPoint(usageMetricsExtensionPoint);

        // The AI dry run checks strategy configs against the strategy schema.
        env.getExtensionPoint(configRegistryValidatorExtensionPoint).register(
          createAuthConfigValidator({ getStrategies: strategies }),
        );

        // Role design for agents: the propose tool (dry run + apply) and its guide.
        env.getExtensionPoint(aiToolExtensionPoint).register(
          createProposeRoleTool(),
        );
        const aiGuidance = env.getExtensionPoint(aiGuidanceExtensionPoint);
        for (const section of buildAuthGuidance()) {
          aiGuidance.register(section);
        }

        usageMetrics.register({ kind: "size",
            id: "users",
            label: "Users",
            description: "Number of user accounts (bucketed, no identities).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.user);
              return Number(row?.n ?? 0);
            },
          },
        );
        usageMetrics.register({ kind: "size",
            id: "teams",
            label: "Teams",
            description: "Number of teams (bucketed).",
            collect: async () => {
              const [row] = await database
                .select({ n: usageCount() })
                .from(schema.team);
              return Number(row?.n ?? 0);
            },
          },
        );
        logger.debug("Initializing Auth Backend...");

        db = database;
        // The shared auth read-path cache. Built on the platform CacheManager so
        // invalidation is a `delete` on the shared backend (cluster-wide with a
        // distributed provider), replacing the old broadcast-hook coherence.
        // Held in a local const too so it can be passed where TS can't narrow the
        // mutable module-level `authCache`.
        const resolvedAuthCache = createAuthCache({
          cacheManager,
          logger,
          // Every instance closes the live connections of those sign-ins.
          onSessionsRevoked: async () => {
            try {
              await emitHookRef?.({ hook: coreHooks.signInsRevoked, payload: {} });
            } catch (error) {
              // Each instance also checks its connections every few minutes.
              logger.warn(
                `Failed to announce revoked sign-ins: ${extractErrorMessage(error)}`,
              );
            }
          },
        });
        authCache = resolvedAuthCache;

        await settleRegistration({
          settings,
          hasUsers: async () => {
            const first = await database.select({ id: schema.user.id }).from(schema.user).limit(1);
            return first.length > 0;
          },
        });

        // Dev-auth seed: with CHECKSTACK_DEV_AUTH, every request authenticates
        // as a stable synthetic "dev-user" (see core/backend `dev-auth.ts`) that
        // has no row in this table - so any insert recording a `created_by` /
        // `user` foreign key (e.g. creating an application or a team) fails with
        // "a referenced record does not exist". Seed that row here, in the table
        // OWNER, so dev-auth is fully functional. Idempotent and strictly
        // dev-only; the production auth path never reaches this. The identity
        // MUST match the synthetic user in `dev-auth.ts` (id "dev-user").
        if (process.env.CHECKSTACK_DEV_AUTH === "true") {
          const now = new Date();
          await database
            .insert(schema.user)
            .values({
              id: "dev-user",
              name: "Dev User",
              email: "dev@checkstack.local",
              emailVerified: true,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoNothing();
          logger.warn(
            "Seeded synthetic dev-auth user (CHECKSTACK_DEV_AUTH).",
          );
        }

        // Read every shared setting better-auth is built from. Kept separate
        // from the build so a pod can cheaply detect (via a fingerprint) that
        // another pod changed the settings and converge.
        const loadAuthSettings = async () => {
          const strategySettings: Array<{
            id: string;
            kind: AuthStrategy["kind"];
            enabled: boolean;
            config: unknown;
          }> = [];
          // The email and password method is built into better-auth
          // (`emailAndPassword`), so it contributes only its enabled flag.
          let passwordEnabled = false;
          for (const strategy of strategies()) {
            const enabled = await getStrategyEnabled({
              strategy,
              configService: config,
            });
            if (strategy.kind === "local-credential") {
              passwordEnabled = enabled;
              continue;
            }
            const strategyConfig = await config.get({
              id: strategy.id,
              config: strategy.config,
            });
            strategySettings.push({
              id: strategy.id,
              kind: strategy.kind,
              enabled,
              config: strategyConfig,
            });
          }
          const platformRegistrationConfig = await settings.get(registrationSettings);
          const mcpOAuthConfig = await settings.get(mcpOAuthSettings);
          // Every access rule is a valid OAuth scope. Plugins register theirs
          // after auth initialized (and at runtime), so the set is part of what
          // better-auth is built from and a change rebuilds it.
          const scopeRuleIds = mcpOAuthConfig.enabled
            ? pluginIntrospection()
                .getAllAccessRules()
                .map((rule) => rule.id)
                .toSorted()
            : [];
          return {
            scopeRuleIds,
            strategySettings,
            credentialEnabled: passwordEnabled,
            registrationAllowed: platformRegistrationConfig.allowRegistration,
            mcpOAuthConfig,
          };
        };
        readWriteToolsCeiling = async () => {
          const { writeTools } = await settings.get(mcpOAuthSettings);
          return writeTools;
        };
        type AuthSettings = Awaited<ReturnType<typeof loadAuthSettings>>;
        // In-memory change detection only: compare the serialized settings
        // directly (never persisted or logged, so no hashing is needed).
        const fingerprintOf = (settings: AuthSettings): string =>
          JSON.stringify(settings);

        /** Live registration flag (never a value closed over at build time). */
        const isRegistrationAllowedLive = async (): Promise<boolean> => {
          const { allowRegistration } = await settings.get(registrationSettings);
          return allowRegistration;
        };

        /** Live: may somebody who signs in through a provider add a password? */
        const mayAddPasswordLive = async (): Promise<boolean> => {
          const { allowPasswordForProviderUsers } = await settings.get(registrationSettings);
          return allowPasswordForProviderUsers;
        };

        const trustedProxyHops = trustedProxyHopsFromEnv();
        if (trustedProxyHops !== undefined) {
          logger.info(
            `Trusted-proxy mode: client IP = X-Forwarded-For entry ${trustedProxyHops} from the right (CHECKSTACK_TRUSTED_PROXY_HOPS).`,
          );
        } else if (process.env.NODE_ENV === "production") {
          logger.warn(
            "CHECKSTACK_TRUSTED_PROXY_HOPS is not set: sign-in limits count the first X-Forwarded-For entry, which a client can choose, or the address of the connection. Behind a reverse proxy, set it to the number of proxies.",
          );
        }

        const socialLinking = createSocialLinkingHooks({
          db: database,
          logger,
          baseUrl: process.env.BASE_URL,
          mayAddPassword: mayAddPasswordLive,
          onSessionsRevoked: (sessionIds) =>
            resolvedAuthCache.markSessionsRevoked(sessionIds),
        });

        // Function to initialize/reinitialize better-auth
        const initializeBetterAuth = async (settings: AuthSettings) => {
          logger.debug(
            `Processing ${countLabel({ count: strategies().length, singular: "strategy", plural: "strategies" })}...`,
          );

          // Every enabled `oauth` strategy becomes a better-auth provider:
          // a built-in social provider, or one the strategy itself describes
          // (better-auth's generic OAuth plugin). Never decided by id.
          const enabledOAuth = settings.strategySettings.flatMap(
            ({ id, kind, enabled, config: strategyConfig }) => {
              const strategy = strategyStore.get({ id });
              if (!strategy || kind !== "oauth") return [];
              if (!enabled) {
                logger.debug(`   -> Strategy ${id} is disabled, skipping`);
                return [];
              }
              return [{ strategy, config: strategyConfig }];
            },
          );
          const oauthProviders = buildOAuthProviders({
            strategies: enabledOAuth,
            socialFactories: socialProviderFactories as Record<string, unknown>,
          });
          for (const { id, reason } of oauthProviders.skipped) {
            logger.error(`Sign-in method ${id} was not wired into better-auth: ${reason}`);
          }
          const socialProviders = oauthProviders.socialProviders;

          const {
            credentialEnabled,
            registrationAllowed,
            mcpOAuthConfig,
            scopeRuleIds,
          } = settings;

          const baseUrl = process.env.BASE_URL;
          if (!baseUrl) {
            throw new Error(
              "BASE_URL environment variable is not defined.",
            );
          }

          const betterAuthSecret = process.env.BETTER_AUTH_SECRET;
          if (!betterAuthSecret) {
            throw new Error(
              "BETTER_AUTH_SECRET environment variable is not defined.",
            );
          }

          const passwordReset = createPasswordReset({
            db: database as SafeDatabase<typeof schema>,
            sendTransactional: (input) => clients.notification.sendTransactional(input),
            baseUrl,
            logger,
            authCache: resolvedAuthCache,
            mayCreatePassword: mayAddPasswordLive,
          });

          const checkstackBridge = {
            id: "checkstack-bridge",
            endpoints: {
              trustedLogin: createAuthEndpoint(
                "/internal/trusted-login",
                {
                  method: "POST",
                  body: z.object({ userId: z.string() }),
                },
                async (ctx) => {
                  const secretHeader = ctx.request?.headers.get(
                    "x-checkstack-internal",
                  );
                  // Constant-time compare: `!==` would leak the matching
                  // prefix length of BETTER_AUTH_SECRET through timing.
                  if (
                    !safeSecretEquals({
                      presented: secretHeader,
                      expected: betterAuthSecret,
                    })
                  ) {
                    throw new APIError("UNAUTHORIZED");
                  }

                  const { userId } = ctx.body;
                  const ipAddress =
                    ctx.request?.headers
                      .get("x-forwarded-for")
                      ?.split(",")[0]
                      .trim() || undefined;
                  const userAgent =
                    ctx.request?.headers.get("user-agent") || undefined;

                  const session =
                    await ctx.context.internalAdapter.createSession(
                      userId,
                      false,
                      {
                        ipAddress,
                        userAgent,
                      },
                    );
                  const user =
                    await ctx.context.internalAdapter.findUserById(userId);

                  if (!user) {
                    throw new APIError("NOT_FOUND", {
                      message: "User not found",
                    });
                  }

                  await setSessionCookie(ctx, { session, user });
                  return ctx.json({ success: true, sessionId: session.id });
                },
              ),
            },
          };

          // AI platform OAuth AS + MCP server settings (off by default).
          // A stored "on" this address does not support (BASE_URL changed) must
          // not keep the whole backend from starting.
          const mcpProblem = mcpOAuthConfig.enabled
            ? mcpUnavailableReason({ baseUrl })
            : undefined;
          if (mcpProblem !== undefined) {
            logger.error(
              `AI tools cannot connect: BASE_URL is ${baseUrl}, and connections need an https address (${mcpProblem}). Everything else works. Change BASE_URL or turn the setting off.`,
            );
          }
          const mcpEnabled = mcpOAuthConfig.enabled && mcpProblem === undefined;
          mcpOAuthEnabled = mcpEnabled;

          // The OAuth AS + MCP plugin. Enabled only when an operator opts in.
          // Better Auth 1.7 moved MCP into `@better-auth/mcp`; it is built on
          // the OAuth provider and requires the JWT plugin. We keep opaque
          // access tokens so the resource server can re-apply live scope
          // narrowing on every request. The DCR endpoint (`/oauth2/register`)
          // is gated by both registration flags; the per-IP DCR rate-limit is a
          // separate shared-Postgres counter enforced below.
          const aiOAuthPlugins = mcpEnabled
            ? [
                createConsentGuardPlugin(),
                jwt({ disableSettingJwtHeader: true }),
                mcp(
                  buildMcpProviderOptions({
                    baseUrl,
                    allowDynamicClientRegistration:
                      mcpOAuthConfig.allowDynamicClientRegistration,
                    accessRuleIds: scopeRuleIds,
                    hashToken: (token: string) => hashOAuthToken(token),
                    assertAccountEnabled: (userId) =>
                      assertAccountEnabled({ runner: database, userId }),
                    accessTokenTtlSeconds: mcpOAuthConfig.accessTokenTtlSeconds,
                    refreshTokenTtlSeconds:
                      mcpOAuthConfig.refreshTokenTtlSeconds,
                  }),
                ),
              ]
            : [];

          logger.debug(
            `Initializing Better Auth with ${
              Object.keys(socialProviders).length
            } social and ${oauthProviders.genericProviders.length} generic OAuth providers: ${[
              ...Object.keys(socialProviders),
              ...oauthProviders.genericProviders.map((p) => p.providerId),
            ].join(", ")}`,
          );

          const authOptions: BetterAuthOptions = {
            // OAuth/MCP clients must use the OAuth 2.1 `/oauth2/token` endpoint;
            // the standalone JWT endpoint and response header are not part of
            // that flow and would expose a second token surface.
            disabledPaths: mcpEnabled ? ["/token", ...UNUSED_OAUTH_PATHS] : [],
            database: drizzleAdapter(database, {
              provider: "pg",
              schema: { ...schema },
            }),
            // Brute-force limiter MUST be shared across pods. better-auth
            // defaults to per-pod in-memory storage, which would let N pods each
            // allow the cap = N x the intended limit (state-and-scale §14.5).
            // Back it with the shared `better_auth_rate_limit` table instead.
            // `enabled` is left at better-auth's default (on in production, off
            // in dev) so local development is unaffected.
            rateLimit: {
              customStorage: createBetterAuthRateLimitStore({ db: database }),
            },
            advanced: {
              // The HTTP handler below resolves the client IP and passes it in a
              // header it always overwrites. better-auth on its own reads only a
              // single-entry X-Forwarded-For and otherwise counts every client
              // in ONE bucket.
              ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
              // Ending all sessions of a user reads them first (each one is
              // marked ended); the default stops after 100.
              database: { defaultFindManyLimit: 10_000 },
            },
            session: {
              cookieCache: {
                enabled: true,
                // Session verified from the signed cookie, not the DB, for
                // this long. Revocation closes the window via a shared-cache
                // marker (see browser-session-guard.ts).
                maxAge: SESSION_COOKIE_CACHE_MAX_AGE_SECONDS,
              },
            },
            emailAndPassword: {
              enabled: credentialEnabled,
              autoSignIn: true, // Log in user immediately after successful registration
              disableSignUp: !registrationAllowed,
              minPasswordLength: 8,
              maxPasswordLength: 128,
              // Ends the sessions in the same transaction as the password
              // write; `onPasswordReset` ends the rest.
              revokeSessionsOnPasswordReset: true,
              sendResetPassword: passwordReset.sendResetPassword,
              onPasswordReset: passwordReset.onPasswordReset,
              resetPasswordTokenExpiresIn: 60 * 60, // 1 hour
            },
            socialProviders,
            basePath: "/api/auth",
            baseURL: baseUrl,
            trustedOrigins: [baseUrl],
            databaseHooks: {
              user: {
                create: {
                  before: async (user, ctx) => {
                    // Until onboarding created the first administrator, no
                    // self-service account may be created; afterwards the
                    // registration toggle applies. Both are read LIVE (not the
                    // values this instance was built with), so a toggle on
                    // another pod applies here immediately.
                    const [anyUser] = await database
                      .select({ id: schema.user.id })
                      .from(schema.user)
                      .limit(1);
                    const refusal = selfServiceUserCreationRefusal({
                      anyUserExists: !!anyUser,
                      registrationAllowed: anyUser
                        ? await isRegistrationAllowedLive()
                        : true,
                    });
                    if (refusal) {
                      throw new APIError("FORBIDDEN", refusal);
                    }
                    // Remember the id so the account hook below can tell a
                    // sign-up from an implicit link to an existing user.
                    const { id } = socialLinking.onUserCreate({
                      user,
                      context: ctx,
                    });
                    return { data: { ...user, id } };
                  },
                  after: async (user) => {
                    // Auto-assign the default role (Viewer) to new users (via the
                    // store; a just-created user cannot be cached yet, so no
                    // invalidation).
                    try {
                      await new RoleMembershipStore(
                        database,
                        resolvedAuthCache,
                      ).grantInitialRoles({
                        runner: database,
                        userId: user.id,
                        roleIds: [DEFAULT_ROLE_ID],
                      });
                      logger.debug(
                        `Assigned default role to new user: ${user.id}`,
                      );
                    } catch (error) {
                      // Role might not exist yet on first boot, that's okay
                      logger.debug(
                        `Could not assign default role to ${user.id}: ${error}`,
                      );
                    }
                  },
                },
              },
              account: {
                create: {
                  // No implicit, email-based linking: see
                  // social-account-linking.ts.
                  before: async (account, ctx) => {
                    await socialLinking.onAccountCreate({
                      account,
                      context: ctx,
                    });
                    return { data: account };
                  },
                },
              },
              session: {
                create: {
                  // Every sign-in method ends here.
                  before: async (session) => {
                    await assertAccountEnabled({ runner: database, userId: session.userId });
                  },
                  after: async (session) => {
                    // First sign-in ends an admin invite's linking window.
                    await socialLinking.onSessionCreated({
                      userId: session.userId,
                    });
                  },
                },
                // Every way better-auth itself ends a session (sign-out, a
                // password change or reset, its revoke endpoints) passes here,
                // so a cookie-cached copy ends with the row.
                delete: {
                  after: async (session) => {
                    await resolvedAuthCache.markSessionsRevoked([session.id]);
                  },
                },
              },
            },
            account: {
              accountLinking: {
                // Kept on so the OAuth callback reaches the account hook,
                // which decides every link itself.
                enabled: true,
                // Reach the hook even when the local email is unverified, so
                // the attempt becomes a link request instead of a dead end.
                requireLocalEmailVerified: false,
                // An explicit, session-bound Connect may use a GitHub account
                // with a different email.
                allowDifferentEmails: true,
              },
            },
            // better-auth 1.7.1's own plugin factory return types don't
            // structurally satisfy its BetterAuthPlugin interface under
            // tsgo (init() inference); runtime is unaffected. Cast until
            // the better-auth family upgrade lands (see the
            // @better-auth/oauth-provider hold in managed-overrides.json).
            plugins: [
              checkstackBridge,
              createDisabledAccountPlugin({
                isDisabled: (userId) => isUserDisabled({ runner: database, userId }),
              }),
              // Per-email failure throttle on /sign-in/email, independent of
              // the (spoofable-by-default) client IP. Shared-DB counter.
              createEmailSignInThrottlePlugin({
                reserve: (key) => reserveLoginAttempt({ db: database, key }),
                release: (key) => releaseLoginAttempt({ db: database, key }),
                logger,
              }),
              ...aiOAuthPlugins,
              // Plugin-described OAuth / OIDC providers register as better-auth
              // social providers under the strategy id (sign-in, callback and
              // Connect use the same endpoints as the built-in ones).
              ...(oauthProviders.genericProviders.length > 0
                ? [genericOAuth({ config: oauthProviders.genericProviders })]
                : []),
            ] as BetterAuthPlugin[],
          };

          return betterAuth(authOptions);
        };

        // Initialize better-auth
        let currentFingerprint: string | undefined;
        let currentSettings: AuthSettings | undefined;
        /** Which top-level settings differ (for the reconcile log; never values). */
        let lastChangedKeys: string[] = [];
        const rebuildLocal = async ({ force }: { force: boolean }) => {
          const settings = await loadAuthSettings();
          const fingerprint = fingerprintOf(settings);
          if (!force && fingerprint === currentFingerprint) return false;
          lastChangedKeys = changedAuthSettingKeys({
            before: currentSettings,
            after: settings,
          });
          auth = await initializeBetterAuth(settings);
          currentFingerprint = fingerprint;
          currentSettings = settings;
          return true;
        };
        await rebuildLocal({ force: true });

        // Reload function for dynamic auth config changes. better-auth is an
        // in-process object, so a settings change handled by ONE pod must
        // reach every pod: rebuild here, then broadcast so all other pods
        // rebuild too (plus the periodic reconcile below as a safety net).
        const reloadAuth = async () => {
          logger.info(
            "Reloading authentication configuration...",
          );
          await rebuildLocal({ force: true });
          logger.info("✅ Authentication reloaded successfully");
          if (emitHookRef) {
            try {
              await emitHookRef({
                hook: authInternalHooks.authConfigChanged,
                payload: { originInstanceId: localInstanceId },
              });
            } catch (error) {
              // The periodic reconcile still converges the other pods.
              logger.warn(
                `Failed to broadcast auth config change: ${extractErrorMessage(error)}`,
              );
            }
          }
        };
        reconcileAuth = async () => {
          try {
            if (await rebuildLocal({ force: false })) {
              // The reconcile reads THIS instance's database: the change came
              // from another pod of the same deployment (or a settings write
              // that bypassed reloadAuth), never from a parallel instance on
              // another database (UX critic L14 read it as cross-instance).
              logger.info(
                `Auth settings reloaded (${lastChangedKeys.join(", ") || "unknown"}).`,
              );
            }
          } catch (error) {
            logger.warn(
              `Auth settings reconcile failed: ${extractErrorMessage(error)}`,
            );
          }
        };
        reconcileTimer = setInterval(() => {
          void reconcileAuth?.();
        }, AUTH_SETTINGS_RECONCILE_INTERVAL_MS);
        reconcileTimer.unref?.();

        // IMPORTANT: Seed roles BEFORE syncing access rules so default perms can
        // be assigned. Boot-time seeding lives in access-rule-sync.ts (the one
        // sanctioned non-store writer of the role tables); see its header.
        await seedSystemRoles({ database, logger });

        // Note: Access rule sync happens in afterPluginsReady (when all plugins have registered)

        // 4. Register oRPC router
        const authRouter = createAuthRouter(
          database as SafeDatabase<typeof schema>,
          strategyStore,
          reloadAuth,
          config,
          accessRuleRegistry,
          () => auth,
          logger,
          resourceResolverRegistry,
          resolvedAuthCache,
          {
            getEmitHook: () => emitHookRef,
            listApplicationUsageContributors: applicationUsage.list,
            // `auth.explainAccess` on a procedure reads its contract metadata.
            resolveProcedure: ({ pluginId, procedure }) => {
              const router = contractRegistry.getContracts().get(pluginId) as
                | Record<string, unknown>
                | undefined;
              return router?.[procedure] as ProcedureWithMeta | undefined;
            },
            // The caller's own browser session id (never the cookie-cached
            // copy), so "sign out everywhere" can keep it and the list can
            // mark it current. Undefined for bearer / service callers.
            linkByCode: createLinkByCodeService({
              db: database as SafeDatabase<typeof schema>,
              verification,
              channels: linkCodeChannels,
              providerName: (providerId) => {
                const label = strategyStore.get({ id: providerId })?.label;
                return label === undefined ? providerId : resolveText(label);
              },
              baseUrl: process.env.BASE_URL,
              onSessionsRevoked: (sessionIds) =>
                resolvedAuthCache.markSessionsRevoked(sessionIds),
            }),
            resolveCurrentSessionId: async (headers) => {
              if (!auth || !headers) return;
              const current = await auth.api.getSession({
                headers,
                query: { disableCookieCache: true, disableRefresh: true },
              });
              return current?.session.id;
            },
          },
        );
        // The registration and MCP get / update procedures are served by the
        // platform; a saved change reloads authentication on every pod.
        env.registerSettings({ definition: registrationSettings, onChange: reloadAuth });
        env.registerSettings({
          definition: mcpOAuthSettings,
          beforeChange: ({ patch }) => {
            if (patch.enabled !== true) return;
            const baseUrl = process.env.BASE_URL ?? "";
            if (mcpUnavailableReason({ baseUrl }) === undefined) return;
            throw new ORPCError("PRECONDITION_FAILED", {
              message: `AI tools can only connect to an https address. BASE_URL is ${baseUrl || "not set"}. Serve Checkstack over https and change BASE_URL first.`,
            });
          },
          onChange: reloadAuth,
        });
        rpc.registerRouter({ router: authRouter, contract: authContract, legacyApi });

        // 5. Register Better Auth native handler.
        //
        // The Dynamic Client Registration endpoint (`/api/auth/oauth2/register`)
        // is throttled per client IP by a SHARED-POSTGRES fixed-window counter
        // (state-and-scale §14.5 — never in-memory, so the cap holds across all
        // pods) BEFORE delegating to better-auth. Every other auth route passes
        // straight through.
        rpc.registerHttpHandler({
          handler: async (incoming: Request) => {
          const req = withClientIp(incoming);
          const url = new URL(req.url);
          // Counted only while apps may register at all: otherwise better-auth
          // refuses the request, and a row per caller would be written for
          // nothing.
          const cfg =
            req.method === "POST" && url.pathname.endsWith("/oauth2/register")
              ? await settings.get(mcpOAuthSettings)
              : undefined;
          if (cfg?.enabled && cfg.allowDynamicClientRegistration) {
            const ip = req.headers.get(CLIENT_IP_HEADER) ?? "unknown";
            const result = await checkRateLimit({
              db: database as SafeDatabase<typeof schema>,
              key: `dcr:${ip}`,
              max: cfg.dcrRateLimitMax,
              windowSeconds: cfg.dcrRateLimitWindowSeconds,
            });
            if (!result.allowed) {
              return Response.json(
                {
                  error: "rate_limit_exceeded",
                  error_description:
                    "Too many client registrations from this IP. Try again later.",
                },
                { status: 429 },
              );
            }
          }
          return auth!.handler(req);
        },
        });

        // OAuth discovery for MCP clients. RFC 9728 / RFC 8414 / OIDC put the
        // metadata at the ORIGIN root, path-suffixed by the resource or issuer
        // path (e.g. `/.well-known/oauth-protected-resource/api/ai/mcp`,
        // `/.well-known/oauth-authorization-server/api/auth`), so they never
        // reach the `/api/auth` mount above. better-auth's OAuth provider + MCP
        // plugins answer these from their `onRequest` hooks (which run before
        // the basePath check), so the ORIGINAL address is kept.
        // While the MCP server is disabled the plugins are not installed and
        // better-auth answers 404, which tells a client "no OAuth here".
        for (const wellKnownPath of OAUTH_DISCOVERY_WELL_KNOWN_PATHS) {
          rpc.registerWellKnownHandler({ handler: async (req: Request) => auth!.handler(withClientIp(req)), path: wellKnownPath }
          );
        }

        // All auth management endpoints are now via oRPC (see ./router.ts)
        // Note: Admin user seeding removed - handled via onboarding flow

        const upgradeNotices = env.getExtensionPoint(upgradeNoticeExtensionPoint);
        for (const notice of authUpgradeNotices({
          db: database as SafeDatabase<typeof schema>,
          hasExternalSignIn: async () => {
            for (const strategy of strategyStore.list()) {
              if (
                strategy.kind !== "local-credential" &&
                (await getStrategyEnabled({ strategy, configService: config }))
              ) {
                return true;
              }
            }
            return false;
          },
        })) {
          upgradeNotices.register(notice);
        }

        // Register command palette commands
        env.getExtensionPoint(searchProviderExtensionPoint).register({
          // Auth settings pages (palette + command.findSettings).
          settings: {
            pages: [
              profileSettingsPage,
              apiTokensSettingsPage,
              accessSettingsPage,
              signInSettingsPage,
              aiToolsSettingsPage,
            ],
            // Sign-in methods are found by their own names (read lazily:
            // every strategy plugin has registered by the first lookup).
            keywords: () => strategySearchKeywords({ strategies: strategies() }),
          },
          commands: [
            {
              id: "users",
              label: "Manage users",
              subtitle: "See everybody with an account and change their roles",
              icon: "Users",
              shortcuts: ["meta+shift+u", "ctrl+shift+u"],
              route: resolveRoute(authRoutes.routes.accessSection, { section: "users" }),
              gate: { anyRule: [authAccess.users.read] },
            },
            {
              id: "createUser",
              label: "Create user",
              subtitle: "Add an account for somebody",
              icon: "UserPlus",
              route:
                resolveRoute(authRoutes.routes.accessSection, { section: "users" }) +
                "?action=create",
              gate: { anyRule: [authAccess.users.manage] },
            },
            {
              id: "roles",
              label: "Manage roles",
              subtitle: "Choose what people with a role can see and change",
              icon: "Shield",
              route: resolveRoute(authRoutes.routes.accessSection, { section: "roles" }),
              gate: { anyRule: [authAccess.roles.read] },
            },
            {
              id: "aiTools",
              label: "AI tool settings",
              subtitle: "Let Claude and other AI tools connect (MCP)",
              icon: "Bot",
              route: resolveRoute(authRoutes.routes.aiTools),
              gate: { anyRule: [authAccess.strategies] },
            },
            {
              id: "applications",
              label: "Manage applications",
              subtitle: "Accounts for scripts and other programs",
              icon: "Key",
              route:
                resolveRoute(authRoutes.routes.accessSection, {
                  section: "applications",
                }),
              gate: { anyRule: [authAccess.applications] },
            },
          ],
        });

        // Periodically prune expired better-auth rate-limit rows (see
        // `rateLimitPruneJob`).
        env.registerJob({
          ...rateLimitPruneJob,
          run: async ({ logger: jobLogger }) => {
            const sweepDb = database as SafeDatabase<typeof schema>;
            const { deletedCount: authLimitRows } =
              await pruneExpiredBetterAuthRateLimits({ db: sweepDb });
            const { dcrRateLimitWindowSeconds } =
              await settings.get(mcpOAuthSettings);
            const { deletedCount: throttleRows } =
              await pruneExpiredRateLimitRows({
                db: sweepDb,
                longestWindowSeconds: dcrRateLimitWindowSeconds,
              });
            const { deletedCount: oneTimeIdRows } =
              await pruneExpiredOneTimeIds({ db: sweepDb });
            const deletedCount = authLimitRows + throttleRows + oneTimeIdRows;
            if (deletedCount > 0) {
              jobLogger.debug(
                `Pruned ${deletedCount} expired rate-limit row(s).`,
              );
            }
          },
        });

        // Orphan grant sweep (see `orphan-grants.ts`): one pod at a time.
        const orphanSweepStore = createOrphanSweepStore({
          db: database as SafeDatabase<typeof schema>,
        });
        runOrphanGrantSweep = async () => {
          const lock = await advisoryLock.tryAcquire(ORPHAN_SWEEP_LOCK_KEY);
          if (!lock) {
            logger.debug(
              "Orphan grant sweep already running on another pod, skipping.",
            );
            return;
          }
          try {
            await sweepOrphanGrants({
              store: orphanSweepStore,
              resolverFor: (objectType) =>
                resourceResolverRegistry.get(objectType),
              logger,
              onTypeChanged: async (objectType) => {
                await authCache?.invalidatePrivateObjectIds(objectType);
              },
            });
          } finally {
            await lock.release();
          }
        };
        env.registerJob({
          ...orphanGrantSweepJob,
          run: async () => {
            await runOrphanGrantSweep?.();
          },
        });

        logger.debug("✅ Auth Backend initialized.");
      },
      // Phase 3: After all plugins are ready - sync all access rules including defaults
      afterPluginsReady: async ({ database, logger, onHook, emitHook }) => {
        // Enable the cross-pod auth reload broadcast (see `reloadAuth`).
        emitHookRef = emitHook;
        onHook({
          hook: authInternalHooks.authConfigChanged,
          listener: async ({ originInstanceId }) => {
            if (originInstanceId === localInstanceId) return;
            await reconcileAuth?.();
          },
          options: { mode: "broadcast" },
        });

        // `init` (which sets `authCache`) always runs before this phase; assert
        // it so the deregister-cleanup store below has a real cache to invalidate.
        const resolvedAuthCache = authCache;
        if (!resolvedAuthCache) {
          throw new Error(
            "authCache not initialized before afterPluginsReady",
          );
        }
        // Now that all plugins are ready, the capability registry is complete.
        // FIRST convert pre-1.0 role data to the capability model (once per
        // database, one pod, idempotent): it needs the registry and must run
        // BEFORE the orphan-rule cleanup below, which would otherwise drop
        // grants the conversion still has to read.
        // Even before that: a renamed plugin keeps what roles and teams were
        // granted on its previous id.
        await carryOverRenamedPluginAccess({
          database: database as SafeDatabase<typeof schema>,
          renamed: pluginIntrospection().getRenamedPlugins(),
          logger,
        });
        const allAccessRules = accessRuleRegistry.getAccessRules();
        await runRoleModelConversion({
          store: new RoleMembershipStore(
            database as SafeDatabase<typeof schema>,
            resolvedAuthCache,
          ),
          registry: {
            capabilities: getCapabilities(),
            accessRules: allAccessRules,
          },
          logger,
        });

        // Sync access rules (and the Anonymous role's public defaults).
        // This is critical because during init, other plugins haven't registered yet
        logger.debug(
          `afterPluginsReady: syncing ${countLabel({ count: allAccessRules.length, singular: "access rule" })} from all plugins`,
        );
        await syncAccessRulesToDb({
          database: database as SafeDatabase<typeof schema>,
          logger,
          accessRules: allAccessRules,
          authCache: resolvedAuthCache,
          getCapabilities,
        });

        // Preset roles (Viewer, Responder, Editor) and capability-based roles
        // resolve against the registry of the version that is booting, so a
        // booting pod drops every cached role -> rules entry (a new version may
        // have added capabilities). Idempotent and cheap.
        await resolvedAuthCache.invalidateRoleAccessRules();
        await resolvedAuthCache.invalidateAnonymousAccessRules();

        // Subscribe to access rule registration hook for future registrations
        // This syncs new access rules when other plugins register them dynamically
        onHook({
          hook: coreHooks.accessRulesRegistered,
          listener: async ({ accessRules }) => {
            await carryOverRenamedPluginAccess({
              database: database as SafeDatabase<typeof schema>,
              renamed: pluginIntrospection().getRenamedPlugins(),
              logger,
            });
            await syncAccessRulesToDb({
              database: database as SafeDatabase<typeof schema>,
              logger,
              accessRules,
              getCapabilities,
            });
            // A runtime-registered plugin adds capabilities to the presets.
            await resolvedAuthCache.invalidateRoleAccessRules();
            await resolvedAuthCache.invalidateAnonymousAccessRules();
            // The new rules become valid OAuth scopes here; other pods follow
            // at their next reconcile.
            await reconcileAuth?.();
          },
          options: {
            mode: "work-queue",
            workerGroup: "access-rule-db-sync",
            staleAfterSeconds: "never",
            maxRetries: 5,
          },
        });

        // Subscribe to plugin deregistered hook for access rule cleanup
        // When a plugin is removed at runtime, delete its access rules from DB
        onHook({
          hook: coreHooks.pluginDeregistered,
          listener: async ({ packageName, metadataPluginId }) => {
            // Access rules are keyed `<metadata plugin id>.<rule>`, never by the
            // npm package name; a package without a backend plugin has none.
            if (!metadataPluginId) {
              logger.debug(
                `Package ${packageName} registered no plugin id; no access rules to clean up`,
              );
              return;
            }
            logger.debug(
              `Cleaning up access rules for deregistered plugin: ${metadataPluginId} (package ${packageName})`,
            );

            // Delete all access rules with this plugin's prefix
            const allDbAccessRules = await database
              .select()
              .from(schema.accessRule);
            const pluginAccessRules = selectAccessRulesToRemove({
              accessRules: allDbAccessRules,
              metadataPluginId,
            });

            // Remove the role -> access-rule mappings via the store, which busts
            // the role -> rules cache on the shared backend; then delete the
            // access rules themselves (the `access_rule` table is not cached).
            const accessRuleIds = pluginAccessRules.map((p) => p.id);
            await new RoleMembershipStore(
              database,
              resolvedAuthCache,
            ).removeAccessRuleMappings({ accessRuleIds });
            for (const perm of pluginAccessRules) {
              // Also drop the legacy "admin removed this default" markers that
              // reference the rule (FKs don't cascade).
              await database
                .delete(schema.disabledDefaultAccessRule)
                .where(
                  eq(schema.disabledDefaultAccessRule.accessRuleId, perm.id),
                );
              await database
                .delete(schema.disabledPublicDefaultAccessRule)
                .where(
                  eq(
                    schema.disabledPublicDefaultAccessRule.accessRuleId,
                    perm.id,
                  ),
                );
              await database
                .delete(schema.accessRule)
                .where(eq(schema.accessRule.id, perm.id));
              logger.debug(`   -> Removed access rule: ${perm.id}`);
            }

            logger.debug(
              `Cleaned up ${countLabel({ count: pluginAccessRules.length, singular: "access rule" })} for ${metadataPluginId}`,
            );
          },
          options: {
            mode: "work-queue",
            workerGroup: "access-rule-cleanup",
            staleAfterSeconds: "never",
            maxRetries: 3,
          },
        });

        // No cross-pod broadcast for the auth read-path caches: they run on the
        // platform CacheManager, so a mutation's `invalidate` (a `delete` on the
        // shared backend) is visible to every pod immediately with a distributed
        // provider. The prior per-pod caches + broadcast hooks were removed.

        // Every plugin has registered its resolver by now: clean up grants left
        // on objects that no longer exist. Background and best-effort - a failed
        // sweep retries on the recurring schedule.
        void runOrphanGrantSweep?.().catch((error: unknown) => {
          logger.warn(
            `Orphan grant sweep failed: ${String(error)}`,
          );
        });

        // Every plugin's access rules are registered now: rebuild better-auth
        // so each is a valid OAuth scope (no-op while MCP is off).
        await reconcileAuth?.();

        // Dev personas (`checkstack-dev --as editor|viewer`): seed the real
        // users, role, team and create grants they authenticate as. Strictly
        // dev-only, after the roles and the resource kinds exist.
        if (process.env.CHECKSTACK_DEV_AUTH === "true") {
          const kinds = accessRuleRegistry.getResourceKinds();
          await seedDevPersonas({
            database,
            createCapableTypes: kinds
              .filter((kind) => kind.createCapable)
              .map((kind) => kind.resourceType),
            authCache: resolvedAuthCache,
          });
          logger.warn(
            "Seeded dev personas (editor, viewer) for CHECKSTACK_DEV_AUTH.",
          );
        }

        logger.debug("✅ Auth Backend afterPluginsReady complete.");
      },
    });
  },
});

// AI platform OAuth AS surface: scope narrowing, the introspect-time branch,
// and the shared-Postgres rate limiter (reused/tested by ai-backend + docs).
export {
  narrowScopes,
  expandBundles,
  SCOPE_BUNDLE,
} from "./scope-narrowing";
export {
  narrowedPrincipalFromSession,
  introspectOpaqueToken,
  opaqueBearerToken,
  type IntrospectedOAuthSession,
  type LivePrincipal,
} from "./oauth-branch";
export {
  checkRateLimit,
  windowStartFor,
  type RateLimitResult,
} from "./rate-limit";
