import type { CacheManager } from "@checkstack/cache-api";
import {
  createCachedScope,
  type CachedScope,
} from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/backend-api";
import type { IncidentService } from "./service";

/**
 * 15s — comfortably under the dashboard's 30s `staleTime` so signal-driven
 * invalidation almost always wins, and TTL only acts as a safety net.
 */
const INCIDENT_TTL_MS = 15_000;

const INCIDENT_PREFIX = "incident:";
const SYSTEM_PREFIX = "system:";

const incidentKey = (id: string): string => `${INCIDENT_PREFIX}${id}`;
const systemKey = (systemId: string): string => `${SYSTEM_PREFIX}${systemId}`;

type IncidentResult = Awaited<ReturnType<IncidentService["getIncident"]>>;
type SystemResult = Awaited<ReturnType<IncidentService["getIncidentsForSystem"]>>;

export interface IncidentCache {
  /** Read-through cache for {@link IncidentService.getIncident}. */
  wrapIncident: (
    id: string,
    loader: () => Promise<IncidentResult>,
  ) => Promise<IncidentResult>;

  /** Read-through cache for {@link IncidentService.getIncidentsForSystem}. */
  wrapSystem: (
    systemId: string,
    loader: () => Promise<SystemResult>,
  ) => Promise<SystemResult>;

  /**
   * Invalidate everything affected by a mutation on `incidentId` that
   * touches `systemIds`. Drops:
   *  - the per-incident cache entry
   *  - every per-system cache entry for the affected systems
   *  - every cached list shape (any filter could match)
   *
   * Must be awaited *before* emitting `INCIDENT_UPDATED` signals so any
   * frontend that refetches in response sees fresh data.
   */
  invalidateForMutation: (props: {
    incidentId: string;
    systemIds: readonly string[];
  }) => Promise<void>;

  /** Invalidate every cached entry for one system (used on system deletion). */
  invalidateSystem: (systemId: string) => Promise<void>;

  scope: CachedScope;
}

export function createIncidentCache({
  cacheManager,
  logger,
  onLinksChanged,
}: {
  cacheManager: CacheManager;
  logger: Logger;
  /**
   * Called after every incident mutation (which may add, change or remove an
   * incident -> system link), so the team-access inheritance edge can drop what
   * it derived from the links. Failures are logged, never thrown.
   */
  onLinksChanged?: () => Promise<void>;
}): IncidentCache {
  const scope = createCachedScope({
    cacheManager,
    pluginId: "incident",
    defaultTtlMs: INCIDENT_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`incident cache ${op} failed: ${String(error)}`);
    },
  });

  return {
    wrapIncident: (id, loader) => scope.wrap({ key: incidentKey(id), loader }),
    wrapSystem: (systemId, loader) => scope.wrap({ key: systemKey(systemId), loader }),

    invalidateForMutation: async ({ incidentId, systemIds }) => {
      await Promise.all([
        scope.invalidate({ key: incidentKey(incidentId) }),
        ...systemIds.map((systemId) =>
          scope.invalidate({ key: systemKey(systemId) }),
        ),
        onLinksChanged?.().catch((error: unknown) => {
          logger.warn(`incident link-change hook failed: ${String(error)}`);
        }),
      ]);
    },

    invalidateSystem: async (systemId) => {
      await scope.invalidate({ key: systemKey(systemId) });
    },

    scope,
  };
}
