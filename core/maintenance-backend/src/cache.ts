import type { CacheManager } from "@checkstack/cache-api";
import {
  createCachedScope,
  type CachedScope,
} from "@checkstack/cache-utils";
import type { Logger } from "@checkstack/backend-api";
import type { MaintenanceService } from "./service";

const MAINTENANCE_TTL_MS = 15_000;

const MAINTENANCE_PREFIX = "maintenance:";
const SYSTEM_PREFIX = "system:";

const maintenanceKey = (id: string): string => `${MAINTENANCE_PREFIX}${id}`;
const systemKey = (systemId: string): string => `${SYSTEM_PREFIX}${systemId}`;

type MaintenanceResult = Awaited<
  ReturnType<MaintenanceService["getMaintenance"]>
>;
type SystemResult = Awaited<
  ReturnType<MaintenanceService["getMaintenancesForSystem"]>
>;

export interface MaintenanceCache {
  wrapMaintenance: (
    id: string,
    loader: () => Promise<MaintenanceResult>,
  ) => Promise<MaintenanceResult>;
  wrapSystem: (
    systemId: string,
    loader: () => Promise<SystemResult>,
  ) => Promise<SystemResult>;

  /**
   * Drops the per-maintenance entry, every per-system entry for the
   * affected systems, and every cached list shape. Must be awaited
   * before emitting `MAINTENANCE_UPDATED` so frontend refetches see
   * fresh data.
   */
  invalidateForMutation: (props: {
    maintenanceId: string;
    systemIds: readonly string[];
  }) => Promise<void>;

  invalidateSystem: (systemId: string) => Promise<void>;

  scope: CachedScope;
}

export function createMaintenanceCache({
  cacheManager,
  logger,
  onLinksChanged,
}: {
  cacheManager: CacheManager;
  logger: Logger;
  /**
   * Called after every maintenance mutation (which may add, change or remove a
   * maintenance -> system link), so the team-access inheritance edge can drop
   * what it derived from the links. Failures are logged, never thrown.
   */
  onLinksChanged?: () => Promise<void>;
}): MaintenanceCache {
  const scope = createCachedScope({
    cacheManager,
    pluginId: "maintenance",
    defaultTtlMs: MAINTENANCE_TTL_MS,
    onError: ({ op, error }) => {
      logger.warn(`maintenance cache ${op} failed: ${String(error)}`);
    },
  });

  return {
    wrapMaintenance: (id, loader) =>
      scope.wrap({ key: maintenanceKey(id), loader }),
    wrapSystem: (systemId, loader) => scope.wrap({ key: systemKey(systemId), loader }),

    invalidateForMutation: async ({ maintenanceId, systemIds }) => {
      await Promise.all([
        scope.invalidate({ key: maintenanceKey(maintenanceId) }),
        ...systemIds.map((systemId) =>
          scope.invalidate({ key: systemKey(systemId) }),
        ),
        onLinksChanged?.().catch((error: unknown) => {
          logger.warn(`maintenance link-change hook failed: ${String(error)}`);
        }),
      ]);
    },

    invalidateSystem: async (systemId) => {
      await scope.invalidate({ key: systemKey(systemId) });
    },

    scope,
  };
}
