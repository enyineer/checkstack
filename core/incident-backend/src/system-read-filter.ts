import {
  keepReadableObjects,
  keepReadableObjectsByKey,
  type AuthService,
  type ReadableObjectCaller,
} from "@checkstack/backend-api";
import {
  incidentAccess,
  incidentResourceTypes,
} from "@checkstack/incident-common";

/**
 * Handler-enforced privacy filter of the per-SYSTEM incident reads
 * (`getIncidentsForSystem`, `getBulkIncidentsForSystems`, the system hub).
 * Their gate is `parent` / `parentRecord` on `catalog.system`: it proves the
 * caller may read the SYSTEM, but says nothing about an incident a team marked
 * private. Without this filter every reader of an attached system, anonymous
 * callers of the public endpoint included, received a private incident in
 * full. Pinned by `system-read-filter.test.ts`.
 *
 * Same decision as `getIncident`'s per-id gate: service trusted; anonymous
 * needs `incident.read` in the anonymous role and a non-private incident; a
 * user or application needs the global rule (private incidents excluded) or a
 * team grant on the incident (inherited from its systems included).
 */
type Caller = {
  user: ReadableObjectCaller;
  auth: Pick<
    AuthService,
    "getAnonymousAccessRules" | "filterPublicObjectIds" | "listAccessibleObjectIds"
  >;
};

export function keepReadableIncidents<T extends { id: string }>({
  user,
  auth,
  incidents,
}: Caller & { incidents: T[] }): Promise<T[]> {
  return keepReadableObjects({
    user,
    auth,
    objectType: incidentResourceTypes.incident,
    rule: incidentAccess.incident.read,
    items: incidents,
  });
}

export function keepReadableIncidentsBySystem<T extends { id: string }>({
  user,
  auth,
  incidentsBySystem,
}: Caller & {
  incidentsBySystem: Record<string, T[]>;
}): Promise<Record<string, T[]>> {
  return keepReadableObjectsByKey({
    user,
    auth,
    objectType: incidentResourceTypes.incident,
    rule: incidentAccess.incident.read,
    itemsByKey: incidentsBySystem,
  });
}
