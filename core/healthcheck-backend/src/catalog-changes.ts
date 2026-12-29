import { catalogResourceTypes } from "@checkstack/catalog-common";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";

/**
 * Reactions to catalog changes that decide where health checks run. A check
 * runs once per environment of its system, so the schedule follows the system's
 * environments. The reconcile's catalog read also remembers the new environments
 * and updates the status of each system they changed for, because an
 * environment a system has left no longer counts (system-environments.ts).
 *
 * Both listeners are durable work-queue subscriptions: a failed reconcile
 * throws and the delivery is retried. Repeating one is harmless.
 */
export interface CatalogChangeDeps {
  /** Scoped to `systemIds`, or everything. */
  reconcile: (args: { systemIds?: readonly string[] }) => Promise<void>;
  invalidateSystem: (systemId: string) => Promise<void>;
}

/** For `coreHooks.resourceUpdated`: a system's environments changed. */
export function createSystemEnvironmentsChangedListener({
  reconcile,
  invalidateSystem,
}: CatalogChangeDeps) {
  return async ({
    resourceType,
    ids,
    changedFields,
  }: {
    resourceType: string;
    ids: string[];
    changedFields?: string[];
  }): Promise<void> => {
    if (resourceType !== catalogResourceTypes.system) return;
    // Absent means the owner does not know what changed.
    if (changedFields && !changedFields.includes("environments")) return;
    await reconcile({ systemIds: ids });
    for (const systemId of ids) await invalidateSystem(systemId);
  };
}

/**
 * For `coreHooks.resourceDeleted`: an environment is gone from every system
 * that was in it. The event does not say which, so everything is reconciled.
 */
export function createEnvironmentDeletedListener({
  reconcile,
}: Pick<CatalogChangeDeps, "reconcile">) {
  return async ({ resourceType }: { resourceType: string; ids: string[] }): Promise<void> => {
    if (resourceType !== catalogResourceTypes.environment) return;
    await reconcile({});
  };
}

/** What an assignment sent to a satellite is made of (its names, values, scope). */
const IN_SATELLITE_ASSIGNMENTS: ReadonlySet<string> = new Set([
  healthCheckResourceTypes.configuration,
  catalogResourceTypes.system,
  catalogResourceTypes.environment,
]);

/**
 * For `coreHooks.resourceUpdated` and `coreHooks.resourceDeleted`: satellites
 * keep a copy of their assignments, so an edited or paused check, a renamed
 * system or a changed environment has to reach them. Subscribe it as a
 * broadcast: every pod updates the satellites connected to it.
 */
export function createSatelliteAssignmentsChangedListener({
  notifyAssignmentsChanged,
}: {
  notifyAssignmentsChanged: () => Promise<void>;
}) {
  return async ({ resourceType }: { resourceType: string }): Promise<void> => {
    if (!IN_SATELLITE_ASSIGNMENTS.has(resourceType)) return;
    await notifyAssignmentsChanged();
  };
}
