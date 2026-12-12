import {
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
