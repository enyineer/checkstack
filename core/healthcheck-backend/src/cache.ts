import type { CacheManager } from "@checkstack/cache-api";
import { createCachedScope, type CachedScope } from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/common";
import type { SystemHealthStatusResponse } from "@checkstack/healthcheck-common";
import { statusVectorChanged, type StatusFingerprintInput } from "./status-fingerprint";

/**
 * TTL for a cached status entry. With a distributed backend (Redis) configured,
 * the TTL is only a natural refresh / safety net — cross-pod coherence comes
 * from the SHARED store (a `delete` on one pod is visible to all), not from the
 * TTL. On the default in-memory backend the entry is per-pod; that backend is
 * for single-instance deployments (see the caching-architecture docs).
 */
const STATUS_TTL_MS = 15_000;

const STATUS_KEY_PREFIX = "status:";

/**
 * Per-(system, environment) cache key. The three views
 * `getSystemHealthStatus` serves are three DIFFERENT values and get three
 * distinct keys:
 *
 * - `undefined`: the system ROLLUP (every run, worst-wins across slices),
 *   `status:<system>:all`.
 * - `null`: the ENV-LESS slice only (runs with no environment),
 *   `status:<system>:none`. On a system that also has environments (an
 *   assignment that opted out next to fanned-out ones) this is NOT the
 *   rollup; sharing the rollup key served one view for the other.
 * - an id: that environment's slice, `status:<system>:env:<id>`.
 *
 * Segments are URI-encoded so no system or environment id can forge another
 * key or another system's prefix (`a` must not prefix `ab`).
 */
export function statusKey(systemId: string, environmentId?: string | null): string {
  const base = systemPrefix(systemId);
  if (environmentId === undefined) return `${base}all`;
  if (environmentId === null) return `${base}none`;
  return `${base}env:${encodeURIComponent(environmentId)}`;
}

/** Prefix covering exactly one system's rollup, env-less and per-env keys. */
function systemPrefix(systemId: string): string {
  return `${STATUS_KEY_PREFIX}${encodeURIComponent(systemId)}:`;
}

/**
 * Minimal read surface the cache needs. `HealthCheckService` satisfies it
 * structurally; a narrow interface keeps the cache testable with a stub and
 * documents that the cache is the ONLY sanctioned caller of the raw
 * `getSystemHealthStatus` read (enforced by the `no-direct-system-status-read`
 * lint rule everywhere except this module and the executor/entity compute
 * paths).
 */
export interface HealthStatusReader {
  getSystemHealthStatus(
    systemId: string,
    environmentId?: string | null,
  ): Promise<SystemHealthStatusResponse>;
  /** The environments each system currently has runs for (env-less excluded). */
  getEnvironmentIdsBySystem(systemIds: string[]): Promise<ReadonlyMap<string, readonly string[]>>;
}

/** Per-(system, check, environment) matrix — see {@link HealthCheckCache.readMatrix}. */
export type SystemHealthMatrix = Record<
  string,
  {
    status: SystemHealthStatusResponse["status"];
    checkStatuses: SystemHealthStatusResponse["checkStatuses"];
    environments: Record<
      string,
      {
        status: SystemHealthStatusResponse["status"];
        checkStatuses: SystemHealthStatusResponse["checkStatuses"];
      }
    >;
  }
>;

/**
 * The system-health status cache — a platform interface that is the SINGLE
 * sanctioned reader AND invalidator of a system's derived health status.
 *
 * It is built on the platform {@link CacheManager} (via {@link createCachedScope}),
 * so the active backend is a per-deployment choice: the default in-memory
 * backend (per-pod, single-instance) or a distributed backend such as Redis
 * (shared across pods). Cross-pod coherence therefore comes from the SHARED
 * store — an `invalidate` is a `delete` every pod sees — NOT from any
 * application-level broadcast. Horizontal scaling requires a distributed backend
 * (see `docs/.../architecture/caching.md`).
 *
 * Reads (`read` / `readBulk` / `readMatrix`) serve the RAW (pre-incident-override)
 * status; the router folds incident overrides downstream, so an incident change
 * never touches this cache. `reconcile` is the hot-path invalidator: it evicts
 * ONLY when the per-check status vector actually changed ({@link statusVectorChanged}),
 * so a run that merely refreshes timestamps keeps the cache warm.
 */
export interface HealthCheckCache {
  /**
   * Read-through cache for one (system, environment) status (RAW,
   * pre-override). Omit `environmentId` for the rollup, `null` for the
   * env-less slice, an id for that environment.
   */
  read(
    systemId: string,
    environmentId?: string | null,
  ): Promise<SystemHealthStatusResponse>;

  /** Per-entity read-through cache for many systems' rollup status. */
  readBulk(
    systemIds: string[],
    environmentId?: string,
  ): Promise<Record<string, SystemHealthStatusResponse>>;

  /**
   * Per-(system, check, environment) matrix assembled from cached rollup +
   * per-environment reads. The env set is discovered live per system; each
   * slice read hits the same per-env cache the badge path warms.
   */
  readMatrix(systemIds: string[]): Promise<SystemHealthMatrix>;

  /**
   * Change-gated invalidator for the run hot path. Evicts the (system,
   * environment) key ONLY when the derived status vector changed between
   * `previous` and `next`; a no-op otherwise so a timestamp-only run keeps the
   * cache warm. A per-environment change also evicts the system rollup key
   * (the slice feeds the worst-wins rollup).
   */
  reconcile(args: {
    systemId: string;
    /**
     * Absent = the rollup was written directly; `null` = the env-less slice;
     * a string = that environment. Any slice change also evicts the rollup.
     */
    environmentId?: string | null;
    previous: StatusFingerprintInput;
    next: StatusFingerprintInput;
  }): Promise<void>;

  /** Evict a system's rollup + every per-env key. */
  invalidateSystem(systemId: string): Promise<void>;

  /** Evict every system's status. Returns keys removed. */
  invalidateAllSystems(): Promise<number>;
}

export function createHealthCheckCache({
  cacheManager,
  logger,
  service,
  onStatusChanged,
}: {
  cacheManager: CacheManager;
  logger: Logger;
  /** Read source for cache misses. `HealthCheckService` satisfies this. */
  service: HealthStatusReader;
  /**
   * Called after a system's status entry was evicted because its status
   * changed (`null`: every system). Derived caches keyed on the same system
   * (the bulk heartbeat strips) evict alongside, on the same shared backend.
   */
  onStatusChanged?: (systemId: string | null) => Promise<void>;
}): HealthCheckCache {
  const notifyChanged = async (systemId: string | null): Promise<void> => {
    if (!onStatusChanged) return;
    try {
      await onStatusChanged(systemId);
    } catch (error) {
      logger.warn(`healthcheck derived cache eviction failed: ${String(error)}`);
    }
  };

  const scope: CachedScope = createCachedScope({
    cacheManager,
    pluginId: "healthcheck",
    defaultTtlMs: STATUS_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`healthcheck cache ${op} failed: ${String(error)}`);
    },
  });

  const read: HealthCheckCache["read"] = (systemId, environmentId) =>
    scope.wrap({ key: statusKey(systemId, environmentId), loader: () =>
      service.getSystemHealthStatus(systemId, environmentId) },
    );

  const readBulk: HealthCheckCache["readBulk"] = async (
    systemIds,
    environmentId,
  ) => {
    const values = await scope.wrapMany({ ids: systemIds, keyFor: (id) => statusKey(id, environmentId), loader: (id) => service.getSystemHealthStatus(id, environmentId) });
    const out: Record<string, SystemHealthStatusResponse> = {};
    for (const [i, id] of systemIds.entries()) {
      out[id] = values[i]!;
    }
    return out;
  };

  const readMatrix: HealthCheckCache["readMatrix"] = async (systemIds) => {
    const result: SystemHealthMatrix = {};
    const environmentsOf = await service.getEnvironmentIdsBySystem(systemIds);
    await Promise.all(
      systemIds.map(async (systemId) => {
        const overall = await read(systemId);
        const envIds = environmentsOf.get(systemId) ?? [];
        const environments: SystemHealthMatrix[string]["environments"] = {};
        await Promise.all(
          envIds.map(async (environmentId) => {
            const slice = await read(systemId, environmentId);
            environments[environmentId] = {
              status: slice.status,
              checkStatuses: slice.checkStatuses,
            };
          }),
        );
        result[systemId] = {
          status: overall.status,
          checkStatuses: overall.checkStatuses,
          environments,
        };
      }),
    );
    return result;
  };

  const reconcile: HealthCheckCache["reconcile"] = async ({
    systemId,
    environmentId,
    previous,
    next,
  }) => {
    if (!statusVectorChanged(previous, next)) return; // vector unchanged: keep warm.
    // `scope.invalidate` is a `delete` on the active backend. With a distributed
    // backend that delete is visible to every pod immediately, so no broadcast
    // is needed for cross-pod coherence.
    if (environmentId !== undefined) {
      // A slice (an environment, or the env-less runs) changed. Evict its key
      // AND the system rollup: the slice feeds the worst-wins rollup, so the
      // rollup value may have moved even when its OWN per-check fingerprint
      // can't see it (one slice recovering as another fails keeps
      // `failingSliceCount` put). Sibling slice keys stay warm.
      await scope.invalidate({ key: statusKey(systemId, environmentId) });
    }
    await scope.invalidate({ key: statusKey(systemId) });
    await notifyChanged(systemId);
  };

  const invalidateSystem: HealthCheckCache["invalidateSystem"] = async (
    systemId,
  ) => {
    await scope.invalidatePrefix({ prefix: systemPrefix(systemId) });
    await notifyChanged(systemId);
  };

  const invalidateAllSystems: HealthCheckCache["invalidateAllSystems"] =
    async () => {
      const removed = await scope.invalidatePrefix({ prefix: STATUS_KEY_PREFIX });
      await notifyChanged(null);
      return removed;
    };

  return {
    read,
    readBulk,
    readMatrix,
    reconcile,
    invalidateSystem,
    invalidateAllSystems,
  };
}
