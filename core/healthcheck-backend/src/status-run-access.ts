import { isRuleGranted } from "@checkstack/common";
import type { AuthUser, AuthService } from "@checkstack/backend-api";
import { healthCheckResourceTypes } from "@checkstack/healthcheck-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/**
 * Row scoping for the PUBLIC status run reads (`getHistory`, `getRunStats`).
 *
 * Their contract is `instanceAccess: { global: true }` under the public
 * `healthcheck.status` rule (the inputs are optional, so there is no single id
 * to scope on). Without this filter a caller could read the run timeline of a
 * TEAM-PRIVATE system or configuration they cannot otherwise see. The rule,
 * mirroring the per-system status reads (`parent: catalog.system read`):
 *
 * - a run's SYSTEM must be readable by the caller (global `catalog.system`
 *   read/manage, which skips only private systems without a grant, or a team
 *   grant);
 * - a run's CONFIGURATION must not be private-and-ungranted. Status data never
 *   required configuration read, so only the privacy marker excludes a config.
 *
 * Anonymous callers hold no grants: a run is visible to them when the
 * anonymous role holds global `catalog.system` read AND neither its system nor
 * its configuration is team-private - exactly the middleware's parent
 * behavior for the other public status reads. Trusted services see everything.
 * FAILS CLOSED on S2S errors. Pinned by `status-run-access.test.ts`.
 */

const SYSTEM_READ_RULE = `${catalogResourceTypes.system}.read`;

/**
 * The resolved filter. A key is present ONLY when the caller is restricted on
 * that dimension; an empty list means "nothing visible".
 */
export interface StatusRunFilter {
  systemIds?: string[];
  configurationIds?: string[];
}

/**
 * PURE: turn the candidate and readable id sets into a filter. A dimension is
 * left unrestricted when every candidate is readable.
 */
export function resolveStatusRunFilter({
  candidateSystemIds,
  readableSystemIds,
  candidateConfigurationIds,
  readableConfigurationIds,
}: {
  candidateSystemIds: string[];
  readableSystemIds: string[];
  candidateConfigurationIds: string[];
  readableConfigurationIds: string[];
}): StatusRunFilter {
  const filter: StatusRunFilter = {};
  const readableSystems = new Set(readableSystemIds);
  if (!candidateSystemIds.every((id) => readableSystems.has(id))) {
    filter.systemIds = candidateSystemIds.filter((id) =>
      readableSystems.has(id),
    );
  }
  const readableConfigs = new Set(readableConfigurationIds);
  if (!candidateConfigurationIds.every((id) => readableConfigs.has(id))) {
    filter.configurationIds = candidateConfigurationIds.filter((id) =>
      readableConfigs.has(id),
    );
  }
  return filter;
}

/** PURE: whether a resolved filter lets one (system, configuration) slice through. */
export function statusRunFilterAllows({
  filter,
  systemId,
  configurationId,
}: {
  filter: StatusRunFilter;
  systemId: string;
  configurationId: string;
}): boolean {
  return (
    (filter.systemIds === undefined || filter.systemIds.includes(systemId)) &&
    (filter.configurationIds === undefined ||
      filter.configurationIds.includes(configurationId))
  );
}

/** Whether a rule set grants global `catalog.system` read. */
export function hasGlobalSystemRead(rules: readonly string[]): boolean {
  return isRuleGranted({ granted: rules, rule: SYSTEM_READ_RULE });
}

/**
 * Resolve which candidate systems / configurations the caller may see status
 * runs of, then the filter. Services short-circuit to "unrestricted".
 */
export async function resolveStatusRunFilterForCaller({
  auth,
  user,
  candidateSystemIds,
  candidateConfigurationIds,
}: {
  auth: AuthService;
  user: AuthUser | undefined;
  candidateSystemIds: string[];
  candidateConfigurationIds: string[];
}): Promise<StatusRunFilter> {
  if (user?.type === "service") return {};

  let readableSystemIds: string[];
  let readableConfigurationIds: string[];

  if (user) {
    const rules = user.accessRules ?? [];
    [readableSystemIds, readableConfigurationIds] = await Promise.all([
      listAccessible({
        auth,
        user,
        objectType: catalogResourceTypes.system,
        objectIds: candidateSystemIds,
        hasGlobalAccess: hasGlobalSystemRead(rules),
      }),
      // Status visibility never required configuration read, so the global
      // path is open: only a PRIVATE configuration without a grant drops out.
      listAccessible({
        auth,
        user,
        objectType: healthCheckResourceTypes.configuration,
        objectIds: candidateConfigurationIds,
        hasGlobalAccess: true,
      }),
    ]);
  } else {
    let anonymousRules: string[] = [];
    try {
      anonymousRules = await auth.getAnonymousAccessRules();
    } catch {
      // SECURITY: fail closed.
      anonymousRules = [];
    }
    [readableSystemIds, readableConfigurationIds] = await Promise.all([
      hasGlobalSystemRead(anonymousRules)
        ? listPublic({
            auth,
            objectType: catalogResourceTypes.system,
            objectIds: candidateSystemIds,
          })
        : [],
      // As for authenticated callers, only the privacy marker excludes a
      // configuration (status never required configuration read).
      listPublic({
        auth,
        objectType: healthCheckResourceTypes.configuration,
        objectIds: candidateConfigurationIds,
      }),
    ]);
  }

  return resolveStatusRunFilter({
    candidateSystemIds,
    readableSystemIds,
    candidateConfigurationIds,
    readableConfigurationIds,
  });
}

/** Anonymous privacy filter: the candidate ids that are not team-private. */
async function listPublic({
  auth,
  objectType,
  objectIds,
}: {
  auth: AuthService;
  objectType: string;
  objectIds: string[];
}): Promise<string[]> {
  if (objectIds.length === 0) return [];
  try {
    return await auth.filterPublicObjectIds({ objectType, objectIds });
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return [];
  }
}

async function listAccessible({
  auth,
  user,
  objectType,
  objectIds,
  hasGlobalAccess,
}: {
  auth: AuthService;
  user: AuthUser;
  objectType: string;
  objectIds: string[];
  hasGlobalAccess: boolean;
}): Promise<string[]> {
  if (objectIds.length === 0) return [];
  if (user.type !== "user" && user.type !== "application") return [];
  try {
    return await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType,
      objectIds,
      action: "read",
      hasGlobalAccess,
    });
  } catch {
    // SECURITY: fail closed - an auth outage must not widen access.
    return [];
  }
}
