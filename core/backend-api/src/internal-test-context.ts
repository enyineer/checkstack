/**
 * The `RpcContext` mock for backend-api's OWN tests only. It is not exported
 * from the package: every other package imports `createMockRpcContext` from
 * `@checkstack/test-utils-backend`, which depends on backend-api and so cannot
 * be imported back here without a package cycle. Keep the two in step.
 */
import { mock } from "bun:test";
import { RpcContext, EmitHookFn } from "./rpc";
import { Logger } from "./types";
import { SafeDatabase } from "./plugin-system";
import { HealthCheckRegistry } from "./health-check";
import { CollectorRegistry } from "./collector-registry";
import { QueueManager } from "@checkstack/queue-api";
import { CacheManager } from "@checkstack/cache-api";

/**
 * Build a mock `Logger` whose `.child(...)` returns another mock logger
 * (recursively). Matches the structural contract that
 * `correlationMiddleware` and other binding sites rely on.
 */
function createMockLogger(): Logger {
  const logger: Logger = {
    info: mock(),
    error: mock(),
    warn: mock(),
    debug: mock(),
    child: mock(() => createMockLogger()),
  };
  return logger;
}

/**
 * Creates a mocked oRPC context for testing.
 * By default provides an authenticated user with wildcard access.
 */
export function createMockRpcContext(
  overrides: Partial<RpcContext> = {},
): RpcContext {
  return {
    pluginMetadata: { pluginId: "test-plugin" },
    db: mock() as unknown as SafeDatabase<Record<string, unknown>>,
    logger: createMockLogger(),
    fetch: {
      fetch: mock(),
      forPlugin: mock().mockReturnValue({
        fetch: mock(),
        get: mock(),
        post: mock(),
        put: mock(),
        patch: mock(),
        delete: mock(),
      }),
    },
    auth: {
      authenticate: mock(),
      getCredentials: mock().mockResolvedValue({ headers: {} }),
      getAnonymousAccessRules: mock().mockResolvedValue([]),
      check: mock().mockResolvedValue({ hasAccess: true }),
      listAccessibleObjectIds: mock().mockImplementation(
        (params: { objectIds: string[] }) => Promise.resolve(params.objectIds),
      ),
      // Default: an unrestricted read scope. Tests of a `listFilter` procedure
      // override this per principal (global holder, team grants, neither).
      resolveReadScope: mock().mockResolvedValue({ kind: "all", except: [] }),
      // Default: nothing is private, so anonymous reads see every object.
      filterPublicObjectIds: mock().mockImplementation(
        (params: { objectIds: string[] }) => Promise.resolve(params.objectIds),
      ),
      // Default: assume the caller holds some grant for the type, so an empty
      // filtered result is treated as "legitimately scoped to empty" (200),
      // not "categorically unauthorized" (403). Tests targeting the 403 path
      // override this to return { hasGrant: false }.
      hasAnyTypeGrant: mock().mockResolvedValue({ hasGrant: true }),
      // Default: no sibling create-capability. Tests exercising the
      // `create.alsoAcceptCreatorOf` gate override this to { hasCapability: true }.
      hasCreateCapability: mock().mockResolvedValue({ hasCapability: false }),
      authorizeCreate: mock().mockResolvedValue({
        ownerTeamId: null,
        isPrivate: false,
      }),
      setOwner: mock(() => Promise.resolve()),
      deleteObjectRelations: mock(() => Promise.resolve()),
    },
    healthCheckRegistry: {
      getStrategies: mock().mockReturnValue([]),
      getStrategy: mock(),
      getStrategiesWithMeta: mock().mockReturnValue([]),
    } as unknown as HealthCheckRegistry,
    collectorRegistry: {
      getCollector: mock(),
      getCollectors: mock().mockReturnValue([]),
      getCollectorsForPlugin: mock().mockReturnValue([]),
    } as unknown as CollectorRegistry,
    queueManager: {
      getQueue: mock(),
      getActivePlugin: mock(),
      getPlugins: mock().mockReturnValue([]),
      getPlugin: mock(),
      getActiveConfig: mock(),
      setActiveBackend: mock(),
      getInFlightJobCount: mock(),
      listAllRecurringJobs: mock(),
      startPolling: mock(),
      shutdown: mock(),
    } as unknown as QueueManager,
    cacheManager: {
      getProvider: mock(),
      getActivePlugin: mock().mockReturnValue("memory"),
      getPlugins: mock().mockReturnValue([]),
      getPlugin: mock(),
      getActiveConfig: mock(),
      setActiveBackend: mock(),
      shutdown: mock(),
    } as unknown as CacheManager,
    // Default: authenticated user with wildcard access for testing
    user: { type: "user" as const, id: "test-user", accessRules: ["*"] },
    emitHook: mock() as unknown as EmitHookFn,
    ...overrides,
  };
}
