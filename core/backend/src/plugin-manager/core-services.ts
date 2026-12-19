import {
  createAdvisoryLockService,
  ResourceResolverRegistry,
  type HostEventBus,
  createVersionedRpcClient,
  createSettingsService,
  hostServices,
} from "@checkstack/backend-api/host";
import { Pool } from "pg";
import { setHandlerBodyLimit } from "./http-body-limits";
import type { AnyContractRouter } from "@orpc/contract";
import { wellKnownHandlerKey } from "./well-known";
import { declareTopLevelMount } from "./top-level-handlers";
import {
  coreServices,
  AuthService,
  RpcService,
  RpcClient,
  implementContract,
  type HookUnsubscribe,
} from "@checkstack/backend-api";
import { AuthApi } from "@checkstack/auth-common";
import type { ServiceRegistry } from "../services/service-registry";
import { registerVersionedRouter } from "./versioned-router";
import { rootLogger } from "../logger";
import { db, lockPool } from "../db";
import { jwtService } from "../services/jwt";
import { createRpcClientAsUser, resolveUserPrincipal } from "./user-principal";
import { EventBus } from "../services/event-bus.js";
import { createPluginEventBus } from "./plugin-event-bus";
import { createContractRegistry } from "../services/contract-registry";
import { getPluginSchemaName } from "@checkstack/drizzle-helper";
import { createScopedDb } from "../utils/scoped-db.js";
import {
  WebSocketRouteStoreImpl,
  createScopedWsRegistry,
} from "../services/ws-route-registry";
import {
  CoreReadinessRegistry,
  createScopedReadinessRegistry,
} from "../services/readiness-registry";
import { filterPublicObjectIds } from "../services/public-object-filter";
import { createCoreVerificationService } from "../services/verification";
import { createRateLimiterService } from "../services/rate-limiter";
import { createPostgresHookOutboxStore } from "../services/hook-outbox";
import { createDrizzleVerificationStore } from "../services/verification-store";
import type { VerificationServiceImpl } from "../services/verification-service";
import { createScopedCache, type CacheProvider } from "@checkstack/cache-api";
import {
  AUTH_CACHE_PLUGIN_ID,
  ANONYMOUS_ACCESS_RULES_CACHE_KEY,
  privateObjectIdsCacheKey,
} from "@checkstack/auth-common";

/**
 * Check if a PostgreSQL schema exists.
 */
async function schemaExists(pool: Pool, schemaName: string): Promise<boolean> {
  const result = await pool.query(
    "SELECT 1 FROM information_schema.schemata WHERE schema_name = $1",
    [schemaName],
  );
  return result.rows.length > 0;
}

/**
 * Registers all core services with the service registry.
 * Extracted from PluginManager for better organization.
 * Returns the global registries for lifecycle cleanup.
 */
export function registerCoreServices({
  registry,
  adminPool,
  pluginRpcRouters,
  pluginHttpHandlers,
  pluginContractRegistry,
  getPluginTitle,
  registerContractAccessRules,
  trackHookSubscription,
}: {
  registry: ServiceRegistry;
  adminPool: Pool;
  pluginRpcRouters: Map<string, unknown>;
  pluginHttpHandlers: Map<string, (req: Request) => Promise<Response>>;
  pluginContractRegistry: Map<string, unknown>;
  getPluginTitle?: (pluginId: string) => string | undefined;
  /**
   * Registers the access rules a freshly registered contract uses (the
   * plugin-owned ones), so `rpc.registerRouter` is the only call a plugin makes
   * for rules its procedures use.
   */
  registerContractAccessRules?: (args: {
    pluginId: string;
    contract: AnyContractRouter;
  }) => void;
  /**
   * Receives the unsubscribe of every subscription a plugin makes through its
   * `coreServices.eventBus`, so uninstalling the plugin removes them.
   */
  trackHookSubscription?: (args: {
    pluginId: string;
    unsubscribe: HookUnsubscribe;
  }) => void;
}): {
  wsStore: WebSocketRouteStoreImpl;
  readinessRegistry: CoreReadinessRegistry;
  /** The verification service with its sweep (for the core sweep job). */
  getVerificationService: () => Promise<VerificationServiceImpl>;
} {
  // Anonymous access rules are read on every unauthenticated request that
  // reaches a `public` endpoint, yet change only when an admin edits the
  // anonymous role. We cache the resolved list on the shared platform cache
  // under auth-backend's scope + key, so a distributed backend (Redis) gives a
  // sub-ms, non-blocking read across every pod and auth-backend's edit deletes
  // the same entry cluster-wide. Lazily built (the CacheManager is a service).
  const ANONYMOUS_RULES_TTL_MS = 60_000;
  let anonymousRulesCache: CacheProvider | undefined;
  const getAnonymousRulesCache = async (): Promise<CacheProvider> => {
    if (!anonymousRulesCache) {
      const cacheManager = await registry.get(coreServices.cacheManager, {
        pluginId: "core",
      });
      anonymousRulesCache = createScopedCache({
        pluginId: AUTH_CACHE_PLUGIN_ID,
        provider: cacheManager.getProvider(),
      });
    }
    return anonymousRulesCache;
  };

  // 1. Database Factory (Scoped)
  registry.registerFactory(coreServices.database, async (metadata) => {
    const { pluginId, previousPluginIds } = metadata;
    const assignedSchema = getPluginSchemaName(pluginId);

    // Pre-flight: Check if this is a schema rename scenario
    if (previousPluginIds && previousPluginIds.length > 0) {
      for (const oldId of previousPluginIds) {
        const oldSchema = getPluginSchemaName(oldId);
        const oldExists = await schemaExists(adminPool, oldSchema);
        const newExists = await schemaExists(adminPool, assignedSchema);

        if (oldExists && !newExists) {
          rootLogger.info(
            `🔄 Renaming schema ${oldSchema} → ${assignedSchema} for plugin ${pluginId}`,
          );
          await adminPool.query(
            `ALTER SCHEMA "${oldSchema}" RENAME TO "${assignedSchema}"`,
          );
          break; // Only one rename needed
        }
      }
    }

    // Schema is created in plugin-loader.ts before migrations run.
    // Create scoped proxy on shared pool (no new connections)
    return createScopedDb(db, assignedSchema);
  });

  // 1b. Advisory Lock Factory (server-global, backed by the DEDICATED
  // `lockPool`, NOT `adminPool`). Both session locks (`tryAcquire`) and the
  // transaction-scoped `withXactLock` HOLD a connection for the lock's whole
  // lifetime while the locked work runs on `adminPool`. Drawing the lock
  // connection from a separate pool keeps the acquire graph acyclic
  // (lockPool -> adminPool, never back), so a held lock can never starve the
  // work pool into the `idle in transaction` deadlock. See `db.ts`.
  const advisoryLockService = createAdvisoryLockService(lockPool);
  registry.registerFactory(
    coreServices.advisoryLock,
    () => advisoryLockService,
  );

  // 2. Logger Factory
  registry.registerFactory(coreServices.logger, (metadata) => {
    return rootLogger.child({ plugin: metadata.pluginId });
  });

  // 3. Auth Factory (Scoped)
  registry.registerFactory(coreServices.auth, (metadata) => {
    const { pluginId } = metadata;
    const authService: AuthService = {
      authenticate: async (request: Request) => {
        const authHeader = request.headers.get("Authorization");
        const token = authHeader?.replace("Bearer ", "");

        // Strategy A: Service Token (backend-to-backend)
        if (token) {
          const payload = await jwtService.verify(token);
          if (payload && payload.service) {
            // Service tokens return ServiceUser type
            return {
              type: "service" as const,
              pluginId: payload.service as string,
            };
          }

          // App-principal token: minted by `rpcClientAs` so an automation can
          // run as its configured service account. Resolve the application's
          // CURRENT rules/teams LIVE (never trust frozen claims) and return an
          // `application` principal, so it flows through the full access-rule
          // and team-scope enforcement - NOT the trusted service short-circuit.
          if (payload && typeof payload.appPrincipal === "string") {
            try {
              const rpcClient = await registry.get(coreServices.rpcClient, {
                pluginId: "core",
              });
              const authClient = rpcClient.forPlugin(AuthApi);
              const enriched = await authClient.enrichApplicationPrincipal({
                applicationId: payload.appPrincipal,
              });
              if (!enriched) return; // app no longer exists -> unauthenticated
              return {
                type: "application" as const,
                id: enriched.id,
                name: enriched.name,
                roles: enriched.roles,
                accessRules: enriched.accessRules,
                teamIds: enriched.teamIds,
              };
            } catch (error) {
              // SECURITY: Fail-Closed - never fall back to a broader principal.
              rootLogger.error(
                `[auth] app-principal enrichment failed for ${payload.appPrincipal}; denying. Error: ${error}`,
              );
              return;
            }
          }

          // User-principal token: minted by `rpcClientAsUser` for trusted
          // infrastructure that verified a person out of band (a signed chat
          // button click mapped to a linked user). See `user-principal.ts`.
          if (payload && typeof payload.userPrincipal === "string") {
            try {
              const platformClient = await registry.get(
                coreServices.rpcClient,
                { pluginId: "core" },
              );
              return await resolveUserPrincipal({
                userId: payload.userPrincipal,
                authClient: platformClient.forPlugin(AuthApi),
                logger: rootLogger,
              });
            } catch (error) {
              // SECURITY: fail closed.
              rootLogger.error(
                `[auth] user-principal resolution failed; denying. Error: ${error}`,
              );
              return;
            }
          }
        }

        // Strategy B: User Token (via registered strategy)
        try {
          const authenticator = await registry.get(
            hostServices.requestAuthenticator,
            metadata,
          );
          if (authenticator) {
            // validate() returns the authenticated principal, or undefined
            return await authenticator.validate(request);
          }
        } catch {
          // No strategy registered yet
        }
      },

      getCredentials: async () => {
        const token = await jwtService.sign({ service: pluginId }, "5m");
        return { headers: { Authorization: `Bearer ${token}` } };
      },

      getAnonymousAccessRules: async (): Promise<string[]> => {
        // Serve from the shared platform cache. With a distributed backend the
        // entry is written here and DELETED cluster-wide by auth-backend when the
        // anonymous role changes, so no broadcast is needed (the old
        // `coreHooks.anonymousAccessRulesInvalidated` hook was removed). A cache
        // outage falls through to the RPC (fail open), never a failed request.
        const cache = await getAnonymousRulesCache().catch(() => {
          return; // cache unavailable → fall through to RPC (fail open)
        });
        if (cache) {
          try {
            const cached = await cache.get<string[]>({
              key: ANONYMOUS_ACCESS_RULES_CACHE_KEY,
            });
            if (cached !== undefined) return cached;
          } catch (error) {
            rootLogger.warn(
              `[auth] getAnonymousAccessRules: cache read failed, falling back to RPC. Error: ${error}`,
            );
          }
        }

        // Miss (or cache unavailable): resolve via RPC to auth-backend and, on
        // success, populate the cache. Failures are NOT cached (no poisoning).
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          const accessRulesResult = await authClient.getAnonymousAccessRules();

          if (cache) {
            try {
              await cache.set({
                key: ANONYMOUS_ACCESS_RULES_CACHE_KEY,
                value: accessRulesResult,
                ttlMs: ANONYMOUS_RULES_TTL_MS,
              });
            } catch (error) {
              rootLogger.warn(
                `[auth] getAnonymousAccessRules: cache write failed. Error: ${error}`,
              );
            }
          }

          return accessRulesResult;
        } catch (error) {
          // RPC client not available yet (during startup), return empty
          rootLogger.warn(
            `[auth] getAnonymousAccessRules: RPC failed, returning empty array. Error: ${error}`,
          );
          return [];
        }
      },

      check: async (params) => {
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          return await authClient.check(params);
        } catch (error) {
          // SECURITY: Fail-Closed — deny access when auth service is unavailable
          rootLogger.error(
            `[auth] check: S2S call failed for ${params.objectType}:${params.objectId}. Denying access (Fail-Closed). Error: ${error}`,
          );
          return { hasAccess: false };
        }
      },

      listAccessibleObjectIds: async (params) => {
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          return await authClient.listAccessibleObjectIds(params);
        } catch (error) {
          // SECURITY: Fail-Closed — return empty set when auth service is unavailable
          rootLogger.error(
            `[auth] listAccessibleObjectIds: S2S call failed for type ${params.objectType}. Denying access (Fail-Closed). Error: ${error}`,
          );
          return [];
        }
      },

      resolveReadScope: async (params) => {
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          return await authClient.resolveReadScope(params);
        } catch (error) {
          // SECURITY: Fail-Closed - an empty scope shows the caller nothing.
          rootLogger.error(
            `[auth] resolveReadScope: S2S call failed for type ${params.objectType}. Denying access (Fail-Closed). Error: ${error}`,
          );
          return { kind: "ids", ids: [] };
        }
      },

      filterPublicObjectIds: async ({ objectType, objectIds }) =>
        // The anonymous privacy filter runs on every anonymous read of a
        // team-scopable type, so the per-type private-id set is served from the
        // SHARED platform cache. auth-backend's `listPrivateObjectIds` handler
        // is its only writer (cache-first, on a miss) and every privacy write
        // deletes the entry cluster-wide, so every pod reads the same answer.
        filterPublicObjectIds({
          objectIds,
          readCachedPrivateIds: async () => {
            const cache = await getAnonymousRulesCache();
            return cache.get<string[]>({
              key: privateObjectIdsCacheKey(objectType),
            });
          },
          loadPrivateIds: async () => {
            const rpcClient = await registry.get(coreServices.rpcClient, {
              pluginId: "core",
            });
            return rpcClient
              .forPlugin(AuthApi)
              .listPrivateObjectIds({ objectType });
          },
          onCacheError: (error) => {
            rootLogger.warn(
              `[auth] filterPublicObjectIds: cache read failed, falling back to RPC. Error: ${error}`,
            );
          },
          onLoadError: (error) => {
            // SECURITY: Fail-Closed — anonymous callers see nothing of this
            // type when privacy cannot be determined.
            rootLogger.error(
              `[auth] filterPublicObjectIds: S2S call failed for type ${objectType}. Hiding all objects (Fail-Closed). Error: ${error}`,
            );
          },
        }),

      hasAnyTypeGrant: async (params) => {
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          return await authClient.hasAnyTypeGrant(params);
        } catch (error) {
          // Fail OPEN here: this gates an ADDITIONAL 403 on already-filtered
          // (empty) results. A transient auth failure should degrade to a
          // 200-empty response, never escalate to a hard 403. Reporting
          // hasGrant:true makes the caller look "scoped to empty", not
          // "categorically unauthorized".
          rootLogger.error(
            `[auth] hasAnyTypeGrant: S2S call failed for type ${params.objectType}. Assuming a grant exists to avoid a spurious 403. Error: ${error}`,
          );
          return { hasGrant: true };
        }
      },

      hasCreateCapability: async (params) => {
        try {
          const rpcClient = await registry.get(coreServices.rpcClient, {
            pluginId: "core",
          });
          const authClient = rpcClient.forPlugin(AuthApi);
          return await authClient.hasCreateCapability(params);
        } catch (error) {
          // Fail-Closed: this is an ADDITIONAL authorizer ORed into the create
          // gate. Reporting no capability never wrongly grants a create (the
          // primary `authorizeCreate` still rejects a truly unauthorized caller);
          // it only risks a spurious 403 for a legitimate sibling-creator during
          // a transient auth outage — the safe direction.
          rootLogger.error(
            `[auth] hasCreateCapability: S2S call failed for type ${params.objectType}. Reporting no capability (Fail-Closed). Error: ${error}`,
          );
          return { hasCapability: false };
        }
      },

      authorizeCreate: async (params) => {
        // Fail-Closed: a create authorization that cannot be resolved must NOT
        // silently succeed. Re-throw so the create is rejected.
        const rpcClient = await registry.get(coreServices.rpcClient, {
          pluginId: "core",
        });
        const authClient = rpcClient.forPlugin(AuthApi);
        return await authClient.authorizeCreate(params);
      },

      setOwner: async (params) => {
        // Re-throw on failure rather than swallowing it. NOTE: this runs in the
        // auth middleware AFTER the create handler has already returned and
        // committed the resource row (see rpc.ts post-handler write), so there
        // is no automatic rollback — the throw surfaces a 5xx to the caller and
        // the object is left WITHOUT its owner tuple. An ownerless object has
        // zero team grants and no public marker, so access falls back to the
        // global rule (visible to global-rule holders, NOT to the intended
        // team) — a consistency gap, not a leak. There is no reconciler yet;
        // re-throwing at least makes the failure loud instead of silent.
        const rpcClient = await registry.get(coreServices.rpcClient, {
          pluginId: "core",
        });
        const authClient = rpcClient.forPlugin(AuthApi);
        await authClient.setOwner(params);
      },

      deleteObjectRelations: async (params) => {
        const rpcClient = await registry.get(coreServices.rpcClient, {
          pluginId: "core",
        });
        await rpcClient.forPlugin(AuthApi).deleteObjectRelations(params);
      },
    };
    return authService;
  });

  // 4. Fetch Factory (Scoped)
  registry.registerFactory(coreServices.fetch, async (metadata) => {
    const auth = await registry.get(coreServices.auth, metadata);
    const apiBaseUrl = process.env.INTERNAL_URL || "http://localhost:3000";

    const fetchWithAuth = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const { headers: authHeaders } = await auth.getCredentials();
      const mergedHeaders = new Headers(init?.headers);
      for (const [k, v] of Object.entries(authHeaders)) {
        mergedHeaders.set(k, v);
      }
      return fetch(input, { ...init, headers: mergedHeaders });
    };

    const forPlugin = (targetPluginId: string) => {
      const pluginBaseUrl = `${apiBaseUrl}/api/${targetPluginId}`;

      const pluginFetch = async (path: string, init?: RequestInit) => {
        const url = `${pluginBaseUrl}${path.startsWith("/") ? "" : "/"}${path}`;
        return fetchWithAuth(url, init);
      };

      return {
        fetch: pluginFetch,
        get: (path: string, init?: RequestInit) =>
          pluginFetch(path, { ...init, method: "GET" }),
        post: (path: string, body?: unknown, init?: RequestInit) =>
          pluginFetch(path, {
            ...init,
            method: "POST",
            headers: { "Content-Type": "application/json", ...init?.headers },
            body: body ? JSON.stringify(body) : undefined,
          }),
        put: (path: string, body?: unknown, init?: RequestInit) =>
          pluginFetch(path, {
            ...init,
            method: "PUT",
            headers: { "Content-Type": "application/json", ...init?.headers },
            body: body ? JSON.stringify(body) : undefined,
          }),
        patch: (path: string, body?: unknown, init?: RequestInit) =>
          pluginFetch(path, {
            ...init,
            method: "PATCH",
            headers: { "Content-Type": "application/json", ...init?.headers },
            body: body ? JSON.stringify(body) : undefined,
          }),
        delete: (path: string, init?: RequestInit) =>
          pluginFetch(path, { ...init, method: "DELETE" }),
      };
    };

    return {
      fetch: fetchWithAuth,
      forPlugin,
    };
  });

  // 5. RPC Client Factory (Scoped, Typed)
  registry.registerFactory(coreServices.rpcClient, async (metadata) => {
    const fetchService = await registry.get(coreServices.fetch, metadata);
    const apiBaseUrl = process.env.INTERNAL_URL || "http://localhost:3000";

    // Versioned client over the fetch service (already has auth): each
    // `forPlugin(def)` addresses `/api/<pluginId>/v<def.version>`.
    const rpcClient: RpcClient = createVersionedRpcClient({
      baseUrl: apiBaseUrl,
      fetch: fetchService.fetch,
    });

    return rpcClient;
  });

  // 5b. Application-scoped RPC Client Factory.
  // Returns a builder that mints a short-lived app-principal token and returns
  // a client re-entering the live router AS THAT APPLICATION. The receiving
  // `authenticate` (Strategy A) resolves the token to an `application`
  // principal, so the call runs through the full access-rule + team-scope
  // enforcement - NOT the trusted service short-circuit. The automation
  // dispatch engine uses this to run an automation as its `runAs` account.
  registry.registerFactory(hostServices.rpcClientAs, () => {
    const apiBaseUrl = process.env.INTERNAL_URL || "http://localhost:3000";
    return async ({
      applicationId,
    }: {
      applicationId: string;
    }): Promise<RpcClient> => {
      // Mint a FRESH short-lived token PER REQUEST (not once at client
      // construction). An automation run can stay live far longer than the
      // token TTL within a single un-suspended stretch - a long AI agent loop
      // making many tool calls, or many sequential actions - and a client that
      // baked one token would start failing with 401s once it expired. Minting
      // per request (mirroring the trusted client's `getCredentials`) means the
      // TTL only has to outlive a single in-flight request. (Across a
      // suspend/resume the engine rebuilds the client, so waits are unaffected
      // either way.)
      const authedFetch = async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> => {
        const token = await jwtService.sign(
          { appPrincipal: applicationId },
          "5m",
        );
        const headers = new Headers(init?.headers);
        headers.set("Authorization", `Bearer ${token}`);
        return fetch(input, { ...init, headers });
      };
      return createVersionedRpcClient({
        baseUrl: apiBaseUrl,
        fetch: authedFetch,
      });
    };
  });

  // 5c. User-scoped RPC Client Factory (see `hostServices.rpcClientAsUser`).
  // Mints a short-lived user-principal token PER REQUEST; the receiving
  // `authenticate` resolves it live through `auth.enrichUserPrincipal`.
  registry.registerFactory(hostServices.rpcClientAsUser, () =>
    createRpcClientAsUser({
      apiBaseUrl: process.env.INTERNAL_URL || "http://localhost:3000",
      sign: (payload) => jwtService.sign(payload, "5m"),
      createClient: ({ baseUrl, fetch: authedFetch }) =>
        createVersionedRpcClient({ baseUrl, fetch: authedFetch }),
    }),
  );

  // 6c. Resource Resolver Registry (in-process singleton). Owning plugins
  // register a name/search resolver for their team-scopable resource types at
  // init; the auth backend reads it to render team grants by name and power the
  // grant picker. Same instance for every consumer in this process.
  const globalResourceResolverRegistry = new ResourceResolverRegistry({
    onInheritanceListenerError: ({ childType, error }) =>
      rootLogger.error(
        `A team-inheritance links-changed listener for ${childType} failed: ${String(error)}`,
      ),
  });
  registry.registerFactory(
    hostServices.resourceResolverRegistry,
    () => globalResourceResolverRegistry,
  );

  // 6d. Contract registry: live read-only view of every plugin's contract with
  // change notifications (runtime install/removal). Consumed by ai-backend to
  // project procedures into AI tools without importing any plugin's *-common.
  const globalContractRegistry = createContractRegistry({
    contracts: pluginContractRegistry,
    getPluginTitle,
  });
  registry.registerFactory(
    hostServices.contractRegistry,
    () => globalContractRegistry,
  );

  // 7. RPC Service (Scoped Factory - uses pluginId for path derivation)
  registry.registerFactory(coreServices.rpc, (metadata) => {
    const { pluginId } = metadata;
    return {
      registerRouter: ({
        router,
        contract,
        version: requestedVersion,
      }: {
        router: unknown;
        contract: unknown;
        version?: number;
      }): void => {
        const version = registerVersionedRouter({
          routers: pluginRpcRouters,
          contracts: pluginContractRegistry,
          metadata,
          router,
          contract,
          version: requestedVersion,
        });
        registerContractAccessRules?.({
          pluginId,
          contract: contract as AnyContractRouter,
        });
        rootLogger.debug(
          `   -> Registered oRPC router and contract for '${pluginId}' at '/api/${pluginId}/v${version}' (alias: '/api/${pluginId}' for v1)`,
        );
      },
      implement: implementContract,
      registerHttpHandler: ({
        handler,
        path = "/",
        maxBodyBytes,
        mount,
      }: {
        handler: (req: Request) => Promise<Response>;
        path?: string;
        maxBodyBytes?: number;
        mount?: { segment: string; secretPathSegments?: number };
      }): void => {
        if (mount) {
          declareTopLevelMount({
            segment: mount.segment,
            handler,
            secretPathSegments: mount.secretPathSegments ?? 0,
            ...(maxBodyBytes === undefined ? {} : { maxBodyBytes }),
          });
          rootLogger.debug(
            `   -> Registered top-level HTTP handler for '${pluginId}' at '/api/${mount.segment}'`,
          );
          return;
        }
        const fullPath = `/api/${pluginId}${path === "/" ? "" : path}`;
        setHandlerBodyLimit({ handler, maxBodyBytes });
        pluginHttpHandlers.set(fullPath, handler);
        rootLogger.debug(
          `   -> Registered HTTP handler for '${pluginId}' at '${fullPath}'`,
        );
      },
      registerWellKnownHandler: ({
        handler,
        path,
      }: {
        handler: (req: Request) => Promise<Response>;
        path: string;
      }): void => {
        const fullPath = wellKnownHandlerKey({ path });
        pluginHttpHandlers.set(fullPath, handler);
        rootLogger.debug(
          `   -> Registered well-known handler for '${pluginId}' at '${fullPath}'`,
        );
      },
    } satisfies RpcService;
  });

  // 8. Config Service (Scoped Factory)
  registry.registerFactory(coreServices.config, async (metadata) => {
    const { ConfigServiceImpl } = await import("../services/config-service.js");
    return new ConfigServiceImpl(
      metadata.pluginId,
      db,
      rootLogger.child({ plugin: metadata.pluginId }),
    );
  });

  // 8b. Settings Service (Scoped Factory): typed `defineSettings` access over
  // the plugin's own ConfigService.
  registry.registerFactory(coreServices.settings, async (metadata) => {
    const config = await registry.get(coreServices.config, metadata);
    return createSettingsService({ config });
  });

  // 9. EventBus (Global Singleton)
  let eventBusInstance: HostEventBus | undefined;
  const getHostEventBus = async (): Promise<HostEventBus> => {
    if (!eventBusInstance) {
      const queueManager = await registry.get(coreServices.queueManager, {
        pluginId: "core",
      });
      const logger = await registry.get(coreServices.logger, {
        pluginId: "core",
      });
      const bus = new EventBus(queueManager, logger);
      // Outbox hooks are recorded in `hook_outbox` and relayed (see
      // `Hook.outbox`); the relay starts once every plugin's listeners exist.
      bus.configureOutbox({
        store: createPostgresHookOutboxStore({ db }),
        executor: db,
      });
      eventBusInstance = bus;
    }
    return eventBusInstance;
  };
  // The unbound bus the host wires plugins with ...
  registry.registerFactory(hostServices.eventBus, getHostEventBus);
  // ... and the bus a plugin receives: bound to it, tracked for uninstall.
  registry.registerFactory(coreServices.eventBus, async (metadata) =>
    createPluginEventBus({
      bus: await getHostEventBus(),
      pluginId: metadata.pluginId,
      track: (unsubscribe) =>
        trackHookSubscription?.({ pluginId: metadata.pluginId, unsubscribe }),
    }),
  );

  // 10. WebSocket Route Registry (Scoped Factory - auto-prefixes with pluginId)
  const globalWsStore = new WebSocketRouteStoreImpl();
  registry.registerFactory(hostServices.wsRegistry, (metadata) =>
    createScopedWsRegistry(globalWsStore, metadata.pluginId),
  );

  // 11. Readiness Registry (Scoped Factory)
  // Plugins contribute probes that are aggregated by the /ready endpoint.
  const globalReadinessRegistry = new CoreReadinessRegistry();
  registry.registerFactory(hostServices.readinessRegistry, (metadata) =>
    createScopedReadinessRegistry({
      global: globalReadinessRegistry,
      owner: metadata,
    }),
  );

  // 12. Verification codes (Global Singleton): challenges, audit trail and the
  // atomic issue rate limits in the core Postgres schema. Built lazily on
  // first use.
  let verificationService: Promise<VerificationServiceImpl> | undefined;
  const getVerificationService = (): Promise<VerificationServiceImpl> => {
    verificationService ??= Promise.resolve().then(() =>
      createCoreVerificationService({
        logger: rootLogger.child({ plugin: "core.verification" }),
      }),
    );
    return verificationService;
  };
  registry.registerFactory(coreServices.verification, () =>
    getVerificationService(),
  );

  // 13. Rate limiter (Scoped): the verification store's atomic quota step,
  // keys namespaced per plugin. Cluster-wide exact (one Postgres row lock).
  registry.registerFactory(coreServices.rateLimiter, (metadata) =>
    createRateLimiterService({
      store: createDrizzleVerificationStore({ db }),
      pluginId: metadata.pluginId,
    }),
  );

  // Return global registries for lifecycle cleanup
  return {
    wsStore: globalWsStore,
    readinessRegistry: globalReadinessRegistry,
    getVerificationService,
  };
}
