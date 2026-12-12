import {
  filterReadableObjectIds,
  keepReadableObjects,
  keepReadableObjectsByKey,
  type AuthService,
  type ReadableObjectCaller,
} from "@checkstack/backend-api";
import {
  maintenanceAccess,
  maintenanceResourceTypes,
} from "@checkstack/maintenance-common";

/**
 * Handler-enforced privacy filter of the per-SYSTEM maintenance reads
 * (`getMaintenancesForSystem`, `getBulkMaintenancesForSystems`, the system
 * hub). Their gate is `parent` / `parentRecord` on `catalog.system`: it proves
 * the caller may read the SYSTEM, but says nothing about a maintenance a team
 * marked private. Without this filter every reader of an attached system,
 * anonymous callers of the public endpoint included, received a private
 * maintenance in full. Pinned by `system-read-filter.test.ts`.
 *
 * Same decision as `getMaintenance`'s per-id gate: service trusted; anonymous
 * needs `maintenance.read` in the anonymous role and a non-private maintenance;
 * a user or application needs the global rule (private maintenances excluded)
 * or a team grant on the maintenance (inherited from its systems included).
 */
type Caller = {
  user: ReadableObjectCaller;
  auth: Pick<
    AuthService,
    "getAnonymousAccessRules" | "filterPublicObjectIds" | "listAccessibleObjectIds"
  >;
};

const target = {
  objectType: maintenanceResourceTypes.maintenance,
  rule: maintenanceAccess.maintenance.read,
};

export function keepReadableMaintenances<T extends { id: string }>({
  user,
  auth,
  maintenances,
}: Caller & { maintenances: T[] }): Promise<T[]> {
  return keepReadableObjects({ user, auth, ...target, items: maintenances });
}

export function keepReadableMaintenancesBySystem<T extends { id: string }>({
  user,
  auth,
  maintenancesBySystem,
}: Caller & {
  maintenancesBySystem: Record<string, T[]>;
}): Promise<Record<string, T[]>> {
  return keepReadableObjectsByKey({
    user,
    auth,
    ...target,
    itemsByKey: maintenancesBySystem,
  });
}

/** The readable subset of maintenance ids (one batched check). */
export function readableMaintenanceIds({
  user,
  auth,
  ids,
}: Caller & { ids: Iterable<string> }): Promise<Set<string>> {
  return filterReadableObjectIds({ user, auth, ...target, ids });
}
