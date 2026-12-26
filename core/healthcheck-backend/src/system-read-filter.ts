import {
  filterReadableObjectIds,
  keepReadableObjects,
  type AuthService,
  type ReadableObjectCaller,
} from "@checkstack/backend-api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";

/**
 * Handler-enforced privacy filter of the per-SYSTEM configuration read
 * (`getSystemConfigurations`). Its gate is `parent` on `catalog.system`: it
 * proves the caller may read the SYSTEM, but says nothing about a health check
 * a team marked private. Without this filter every reader of a system (with
 * the global configuration read rule) received a private check's full
 * configuration. Pinned by `system-read-filter.test.ts`.
 *
 * Same decision as a `{ by: "id" }` gate on the configuration: service
 * trusted; a user or application needs the global rule (private checks
 * excluded) or a team grant on the check (inherited from its systems
 * included).
 */
export function keepReadableConfigurations<T extends { id: string }>({
  user,
  auth,
  configurations,
}: {
  user: ReadableObjectCaller;
  auth: Pick<
    AuthService,
    "getAnonymousAccessRules" | "filterPublicObjectIds" | "listAccessibleObjectIds"
  >;
  configurations: T[];
}): Promise<T[]> {
  return keepReadableObjects({
    user,
    auth,
    objectType: healthCheckResourceTypes.configuration,
    rule: healthCheckAccess.configuration.read,
    items: configurations,
  });
}

/**
 * Handler-enforced privacy filter of the per-SYSTEM STATUS reads
 * (`getSystemHealthStatus`, `getBulkSystemHealthStatus`,
 * `getBulkSystemHealthMatrix`, `getSystemHealthOverview`,
 * `getSystemCheckHeartbeats`, `getSystemAssociations`, and through them the
 * `healthcheck.checks` / `healthSection` embed widgets). Their gate proves the
 * caller may read the SYSTEM; it says nothing about a check a team marked
 * private, whose name, id and status they used to receive.
 *
 * The decision is the status-visibility rule (the one `status-run-scope.ts`
 * applies to run rows): status visibility never required configuration read,
 * so the global rule is `healthcheck.status` (NOT `configuration.read`). A
 * check is visible to a user or application with a team grant on it
 * (inherited from a system included) or with the global status rule when it is
 * not team-private; to anonymous callers when the anonymous role holds the
 * status rule and the check is not private; a service sees every check. Fails
 * closed on an auth error.
 *
 * The system-level rollup `status` is deliberately NOT narrowed: it is a fact
 * about a system the caller may read and carries no check name or id.
 */
export function statusVisibleCheckIds({
  user,
  auth,
  ids,
}: {
  user: ReadableObjectCaller;
  auth: Pick<
    AuthService,
    "getAnonymousAccessRules" | "filterPublicObjectIds" | "listAccessibleObjectIds"
  >;
  ids: Iterable<string>;
}): Promise<Set<string>> {
  return filterReadableObjectIds({
    user,
    auth,
    objectType: healthCheckResourceTypes.configuration,
    rule: healthCheckAccess.status,
    ids,
  });
}
