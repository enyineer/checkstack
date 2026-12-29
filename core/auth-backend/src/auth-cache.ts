import type { CacheManager } from "@checkstack/cache-api";
import { createCachedScope, type CachedScope } from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/common";
import { SESSION_COOKIE_CACHE_MAX_AGE_SECONDS } from "./account-sessions";
import {
  AUTH_CACHE_PLUGIN_ID,
  ANONYMOUS_ACCESS_RULES_CACHE_KEY,
  privateObjectIdsCacheKey,
} from "@checkstack/auth-common";

/**
 * TTL for every auth read-path cache entry. With a distributed backend (Redis)
 * configured, cross-pod coherence comes from the SHARED store — an
 * `invalidate` is a `delete` every pod sees — so the TTL is only a natural
 * refresh / safety net, not the invalidation mechanism. On the default
 * in-memory backend the entries are per-pod (single-instance deployments only).
 */
const AUTH_CACHE_TTL_MS = 60_000;

/** `user-roles:<userId>` — the role ids a user holds. */
const USER_ROLES_PREFIX = "user-roles:";
/** `role-rules:<roleId>` — the access-rule ids a (non-admin) role grants. */
const ROLE_RULES_PREFIX = "role-rules:";

/** `team-readable:<objectType>:<teamId>` - what one team may read of one type. */
const TEAM_READABLE_PREFIX = "team-readable:";
const teamReadableKey = ({
  objectType,
  teamId,
}: {
  objectType: string;
  teamId: string;
}): string => `${TEAM_READABLE_PREFIX}${objectType}:${teamId}`;

const userRolesKey = (userId: string): string =>
  `${USER_ROLES_PREFIX}${userId}`;
const roleRulesKey = (roleId: string): string =>
  `${ROLE_RULES_PREFIX}${roleId}`;

/**
 * The auth read-path cache — the single sanctioned reader AND invalidator of the
 * two hottest authorization lookups (`user -> role ids`, `role -> access-rule
 * ids`) plus the invalidator of the anonymous-access-rules entry `core/backend`
 * reads.
 *
 * It runs on the platform {@link CacheManager} under the shared
 * {@link AUTH_CACHE_PLUGIN_ID} scope, so with a distributed backend a mutation
 * on ANY pod evicts the affected entry on ALL pods (a user can be load-balanced
 * to any pod, so a stale entry anywhere is an authorization bug) — no
 * application-level broadcast is needed. Reads fail OPEN: a cache-backend outage
 * degrades to a direct DB load, never a failed request.
 *
 * Both resolvers are cache-first: on a hit no DB query runs at all, so the hot
 * authenticated read does not check out a database connection for the parts it
 * can serve from cache.
 */
export interface AuthCache {
  /**
   * A user's role ids, served from cache and loaded via `loadRoles` (the
   * `user_role` join) on a miss. A user with no roles caches as `[]`.
   */
  resolveUserRoles(args: {
    userId: string;
    loadRoles: () => Promise<string[]>;
  }): Promise<string[]>;

  /**
   * `roleId -> access-rule ids` for the given non-admin roles: cache hits are
   * served directly and only the misses are loaded, in ONE batched query via
   * `loadMisses` (which returns a `roleId -> rules` map for the ids it is
   * given). Every miss — including a role that returns no rules — is cached (as
   * `[]`) so it is not re-loaded next request.
   */
  resolveRoleAccessRules(args: {
    nonAdminRoleIds: string[];
    loadMisses: (missRoleIds: string[]) => Promise<Map<string, string[]>>;
  }): Promise<Map<string, string[]>>;

  /** Drop one user's cached roles, or (no argument) every user's. */
  invalidateUserRoles(userId?: string): Promise<void>;

  /** Drop one role's cached rules, or (no argument) every role's. */
  invalidateRoleAccessRules(roleId?: string): Promise<void>;

  /** Drop the cached anonymous access-rules entry `core/backend` reads. */
  invalidateAnonymousAccessRules(): Promise<void>;

  /**
   * The team-private object ids of one type, served from cache and loaded via
   * `loadIds` on a miss. The entry is the one `core/backend`'s anonymous
   * privacy filter (`filterPublicObjectIds`) reads.
   */
  resolvePrivateObjectIds(args: {
    objectType: string;
    loadIds: () => Promise<string[]>;
  }): Promise<string[]>;

  /** Drop the cached team-private id set of one type (privacy changed). */
  invalidatePrivateObjectIds(objectType: string): Promise<void>;

  /**
   * Every object id of `objectType` a TEAM may read through its own grants
   * (direct or inherited through a system), served from cache and loaded via
   * `loadIds` on a miss. Backs `filterTeamReadable` (team notification
   * channels), so a stale entry would deliver to a team that lost access: every
   * team grant write and every inheritance link change invalidates it.
   */
  resolveTeamReadableIds(args: {
    objectType: string;
    teamId: string;
    loadIds: () => Promise<string[]>;
  }): Promise<string[]>;

  /**
   * Drop cached team read sets: of one object type (its inheritance links
   * changed), or (no argument) of every type and team (a grant changed).
   */
  invalidateTeamReadable(objectType?: string): Promise<void>;

  /**
   * Mark browser sessions as revoked so a copy served from Better Auth's
   * signed cookie cache (which skips the database) is rejected on EVERY pod
   * until it would have expired anyway. The session rows themselves are
   * already deleted; this only closes the cookie-cache window.
   */
  markSessionsRevoked(sessionIds: readonly string[]): Promise<void>;

  /** Whether a session id was revoked within the cookie-cache window. */
  isSessionRevoked(sessionId: string): Promise<boolean>;
}

/** `revoked-session:<sessionId>` - a revoked browser session (cookie-cache guard). */
const REVOKED_SESSION_PREFIX = "revoked-session:";
const revokedSessionKey = (sessionId: string): string =>
  `${REVOKED_SESSION_PREFIX}${sessionId}`;

/**
 * How long a revocation marker lives: the cookie-cache lifetime plus a minute
 * of slack for clock skew. After that a cookie-cached copy has expired and
 * Better Auth re-reads the (deleted) session row from the database.
 */
const REVOKED_SESSION_MARKER_TTL_MS =
  (SESSION_COOKIE_CACHE_MAX_AGE_SECONDS + 60) * 1000;

/**
 * A no-op {@link AuthCache} that never caches and never invalidates. It exists
 * ONLY for tests and as the `createAuthRouter` default in test harnesses that do
 * not exercise the role/user caches — production ALWAYS wires the real
 * {@link createAuthCache}. `resolve*` always calls the loader (never a cache
 * hit), so behavior is identical to an uncached read; `invalidate*` is a no-op.
 */
export function createNoopAuthCache(): AuthCache {
  return {
    resolveUserRoles: ({ loadRoles }) => loadRoles(),
    // Mirror the real resolver's empty-set guard (no `inArray([])` query) so an
    // admin-only / no-roles user issues the same queries uncached as cached.
    resolveRoleAccessRules: ({ nonAdminRoleIds, loadMisses }) =>
      nonAdminRoleIds.length === 0
        ? Promise.resolve(new Map<string, string[]>())
        : loadMisses(nonAdminRoleIds),
    invalidateUserRoles: async () => {},
    invalidateRoleAccessRules: async () => {},
    invalidateAnonymousAccessRules: async () => {},
    resolvePrivateObjectIds: ({ loadIds }) => loadIds(),
    invalidatePrivateObjectIds: async () => {},
    resolveTeamReadableIds: ({ loadIds }) => loadIds(),
    invalidateTeamReadable: async () => {},
    markSessionsRevoked: async () => {},
    isSessionRevoked: async () => false,
  };
}

export function createAuthCache({
  cacheManager,
  logger,
  onSessionsRevoked,
}: {
  cacheManager: CacheManager;
  logger: Logger;
  /** Called once the markers are written, so a check then sees them. */
  onSessionsRevoked?: () => Promise<void>;
}): AuthCache {
  const scope: CachedScope = createCachedScope({
    cacheManager,
    pluginId: AUTH_CACHE_PLUGIN_ID,
    defaultTtlMs: AUTH_CACHE_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`auth cache ${op} failed: ${String(error)}`);
    },
  });

  const resolveUserRoles: AuthCache["resolveUserRoles"] = ({
    userId,
    loadRoles,
  }) => scope.wrap({ key: userRolesKey(userId), loader: loadRoles });

  const resolveRoleAccessRules: AuthCache["resolveRoleAccessRules"] = async ({
    nonAdminRoleIds,
    loadMisses,
  }) => {
    // Batched, EPOCH-GUARDED read-through: hits are served from cache and the
    // misses are loaded in ONE query via `loadMisses`, while `wrapManyBatched`
    // (like `scope.wrap`) refuses to write back a value whose key was
    // invalidated mid-load - so a concurrent role-rules revoke truly wins the
    // race and cannot be clobbered by an in-flight loader's stale write. Fail
    // open (a cache-backend outage degrades to a DB load) is handled inside
    // `wrapManyBatched`.
    const rules = await scope.wrapManyBatched({
      ids: nonAdminRoleIds,
      keyFor: roleRulesKey,
      load: async (missRoleIds) => {
        const fresh = await loadMisses(missRoleIds);
        // A role with no rules caches as [] so it is not re-loaded next request.
        return missRoleIds.map((roleId) => fresh.get(roleId) ?? []);
      },
    });

    const rulesByRole = new Map<string, string[]>();
    for (const [i, roleId] of nonAdminRoleIds.entries()) {
      rulesByRole.set(roleId, rules[i]!);
    }
    return rulesByRole;
  };

  return {
    resolveUserRoles,
    resolveRoleAccessRules,
    invalidateUserRoles: async (userId) => {
      await (userId === undefined
        ? scope.invalidatePrefix({ prefix: USER_ROLES_PREFIX })
        : scope.invalidate({ key: userRolesKey(userId) }));
    },
    invalidateRoleAccessRules: async (roleId) => {
      await (roleId === undefined
        ? scope.invalidatePrefix({ prefix: ROLE_RULES_PREFIX })
        : scope.invalidate({ key: roleRulesKey(roleId) }));
    },
    invalidateAnonymousAccessRules: () =>
      scope.invalidate({ key: ANONYMOUS_ACCESS_RULES_CACHE_KEY }),
    resolvePrivateObjectIds: ({ objectType, loadIds }) =>
      scope.wrap({
        key: privateObjectIdsCacheKey(objectType),
        loader: loadIds,
      }),
    invalidatePrivateObjectIds: (objectType) =>
      scope.invalidate({ key: privateObjectIdsCacheKey(objectType) }),
    resolveTeamReadableIds: ({ objectType, teamId, loadIds }) =>
      scope.wrap({
        key: teamReadableKey({ objectType, teamId }),
        loader: loadIds,
      }),
    invalidateTeamReadable: async (objectType) => {
      await scope.invalidatePrefix({
        prefix:
          objectType === undefined
            ? TEAM_READABLE_PREFIX
            : `${TEAM_READABLE_PREFIX}${objectType}:`,
      });
    },
    markSessionsRevoked: async (sessionIds) => {
      // Written straight to the shared provider (not `wrap`): it is a
      // write-once flag, never loaded from the database.
      await Promise.all(
        sessionIds.map(async (sessionId) => {
          try {
            await scope.provider.set({
              key: revokedSessionKey(sessionId),
              value: true,
              ttlMs: REVOKED_SESSION_MARKER_TTL_MS,
            });
          } catch (error) {
            logger.warn(
              `auth cache set failed for revoked session marker: ${String(error)}`,
            );
          }
        }),
      );
      if (sessionIds.length > 0) await onSessionsRevoked?.();
    },
    isSessionRevoked: async (sessionId) => {
      try {
        return (
          (await scope.provider.get<boolean>({
            key: revokedSessionKey(sessionId),
          })) === true
        );
      } catch (error) {
        // Fail open like every other auth cache read: a cache outage must not
        // sign everyone out. The revoked session row is gone, so the session
        // still ends once the cookie cache expires.
        logger.warn(`auth cache get failed: ${String(error)}`);
        return false;
      }
    },
  };
}
