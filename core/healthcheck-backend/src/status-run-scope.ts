import { isRuleGranted } from "@checkstack/common";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  healthCheckAccess,
  healthCheckResourceTypes,
} from "@checkstack/healthcheck-common";
import { catalogResourceTypes } from "@checkstack/catalog-common";

/**
 * THE status-run row rule (the single source): authorization and row scope of
 * the status run reads - the cross-cutting `getHistory` / runHistory and
 * `getRunStats` / runStats, and the one-slice `getAggregatedHistory` (whose
 * `parent: catalog.system` gate the same decision repeats with its systemId).
 * ENFORCED IN THE HANDLER: no
 * declarative instanceAccess mode expresses it (the system id is optional, so
 * `parent` cannot scope a read without one, and `{ by: "global" }` refused
 * every team-grant holder without the global `healthcheck.status` rule).
 *
 * The decision, pinned per principal by `status-run-scope.test.ts`:
 *
 * - A trusted service reads everything.
 * - With a `systemId`, authorize like `parent: catalog.system read`: the
 *   caller holds `healthcheck.status` globally OR a team grant on the system,
 *   AND can read the system (a team grant, or global `catalog.system` read on
 *   a system that is not team-private). Otherwise FORBIDDEN.
 * - Without one, a caller holding neither `healthcheck.status` nor any team
 *   grant on a system or a health check is FORBIDDEN (categorical denial);
 *   everyone else gets the rows they may read.
 * - A `healthcheck.status` holder sees runs whose system is readable and whose
 *   check is not team-private-and-ungranted (the row rule before this change).
 * - A team-grant holder without the rule sees runs of a system they hold a
 *   grant on (checks again not private-and-ungranted) OR of a check they hold
 *   a grant on (on a system they can read).
 *
 * The result is a set of OR-ed row clauses the service applies in SQL before
 * LIMIT / OFFSET, so `total` counts only readable rows.
 */

/**
 * One row clause. A key is present ONLY when the clause restricts that
 * dimension; an empty list matches nothing.
 */
export interface StatusRunFilter {
  systemIds?: string[];
  configurationIds?: string[];
}

export type StatusRunScope =
  | { kind: "unrestricted" }
  | { kind: "deny" }
  /** Rows matching ANY clause; no clause = nothing visible. */
  | { kind: "scoped"; clauses: StatusRunFilter[] };

/** Everything the decision needs about the caller, resolved up front. */
export interface StatusRunFacts {
  principal: "service" | "anonymous" | "member";
  /** `healthcheck.status` held globally (anonymous: by the Anonymous role). */
  hasStatusRule: boolean;
  /** `catalog.system` read held globally (anonymous: by the Anonymous role). */
  hasSystemReadRule: boolean;
  /** A team grant on ANY system or health check (members only). */
  hasAnyGrant: boolean;
  requestedSystemId: string | undefined;
  candidateSystemIds: string[];
  candidateConfigurationIds: string[];
  /** Candidates the caller holds a team grant on. */
  grantedSystemIds: string[];
  grantedConfigurationIds: string[];
  /** Candidates that are not team-private. */
  publicSystemIds: string[];
  publicConfigurationIds: string[];
}

const union = (...lists: string[][]): string[] => [...new Set(lists.flat())];

/** Drop a dimension that covers every candidate (it restricts nothing). */
function reduceClause({
  systemIds,
  configurationIds,
  candidateSystemIds,
  candidateConfigurationIds,
}: {
  systemIds: string[];
  configurationIds: string[];
  candidateSystemIds: string[];
  candidateConfigurationIds: string[];
}): StatusRunFilter | undefined {
  if (systemIds.length === 0 || configurationIds.length === 0) return undefined;
  const clause: StatusRunFilter = {};
  const systems = new Set(systemIds);
  if (!candidateSystemIds.every((id) => systems.has(id))) {
    clause.systemIds = candidateSystemIds.filter((id) => systems.has(id));
  }
  const configs = new Set(configurationIds);
  if (!candidateConfigurationIds.every((id) => configs.has(id))) {
    clause.configurationIds = candidateConfigurationIds.filter((id) =>
      configs.has(id),
    );
  }
  return clause;
}

/** PURE: the caller's scope over status runs, or a denial. */
export function decideStatusRunScope(facts: StatusRunFacts): StatusRunScope {
  if (facts.principal === "service") return { kind: "unrestricted" };

  const readableSystemIds = union(
    facts.grantedSystemIds,
    facts.hasSystemReadRule ? facts.publicSystemIds : [],
  );
  // Status visibility never required configuration read: only a private,
  // ungranted check drops out.
  const visibleConfigurationIds = union(
    facts.grantedConfigurationIds,
    facts.publicConfigurationIds,
  );

  if (facts.requestedSystemId !== undefined) {
    const systemId = facts.requestedSystemId;
    const ownRule =
      facts.hasStatusRule || facts.grantedSystemIds.includes(systemId);
    if (!ownRule || !readableSystemIds.includes(systemId)) {
      return { kind: "deny" };
    }
  } else if (!facts.hasStatusRule && !facts.hasAnyGrant) {
    return { kind: "deny" };
  }

  const raw = facts.hasStatusRule
    ? [
        {
          systemIds: readableSystemIds,
          configurationIds: visibleConfigurationIds,
        },
      ]
    : [
        {
          systemIds: facts.grantedSystemIds,
          configurationIds: visibleConfigurationIds,
        },
        {
          systemIds: readableSystemIds,
          configurationIds: facts.grantedConfigurationIds,
        },
      ];
  const clauses = raw
    .map((clause) =>
      reduceClause({
        ...clause,
        candidateSystemIds: facts.candidateSystemIds,
        candidateConfigurationIds: facts.candidateConfigurationIds,
      }),
    )
    .filter((clause): clause is StatusRunFilter => clause !== undefined);
  if (clauses.some((c) => !c.systemIds && !c.configurationIds)) {
    return { kind: "unrestricted" };
  }
  return { kind: "scoped", clauses };
}

/** PURE: whether a scope lets one (system, configuration) row through. */
export function statusRunScopeAllows({
  scope,
  systemId,
  configurationId,
}: {
  scope: StatusRunScope;
  systemId: string;
  configurationId: string;
}): boolean {
  if (scope.kind === "unrestricted") return true;
  if (scope.kind === "deny") return false;
  return scope.clauses.some(
    (clause) =>
      (clause.systemIds === undefined || clause.systemIds.includes(systemId)) &&
      (clause.configurationIds === undefined ||
        clause.configurationIds.includes(configurationId)),
  );
}

const SYSTEM_READ_RULE = `${catalogResourceTypes.system}.read`;
const STATUS_RULE = healthCheckAccess.status.qualifiedId;

/** Resolve the facts for a caller. FAILS CLOSED on auth errors. */
export async function resolveStatusRunFacts({
  auth,
  user,
  requestedSystemId,
  candidateSystemIds,
  candidateConfigurationIds,
}: {
  auth: AuthService;
  user: AuthUser | undefined;
  requestedSystemId: string | undefined;
  candidateSystemIds: string[];
  candidateConfigurationIds: string[];
}): Promise<StatusRunFacts> {
  const base = {
    requestedSystemId,
    candidateSystemIds,
    candidateConfigurationIds,
  };
  if (user?.type === "service") {
    return {
      ...base,
      principal: "service",
      hasStatusRule: true,
      hasSystemReadRule: true,
      hasAnyGrant: false,
      grantedSystemIds: [],
      grantedConfigurationIds: [],
      publicSystemIds: candidateSystemIds,
      publicConfigurationIds: candidateConfigurationIds,
    };
  }

  const member =
    user && (user.type === "user" || user.type === "application")
      ? { userId: user.id, userType: user.type }
      : undefined;

  let rules: readonly string[] = [];
  if (member) {
    rules = user?.accessRules ?? [];
  } else {
    try {
      rules = await auth.getAnonymousAccessRules();
    } catch {
      rules = [];
    }
  }

  const failClosed = async <T>(work: () => Promise<T>, fallback: T) => {
    try {
      return await work();
    } catch {
      return fallback;
    }
  };
  const granted = (objectType: string, objectIds: string[]) =>
    member && objectIds.length > 0
      ? failClosed(
          () =>
            auth.listAccessibleObjectIds({
              ...member,
              objectType,
              objectIds,
              action: "read",
              hasGlobalAccess: false,
            }),
          [],
        )
      : Promise.resolve([]);
  const publicOf = (objectType: string, objectIds: string[]) =>
    objectIds.length > 0
      ? failClosed(() => auth.filterPublicObjectIds({ objectType, objectIds }), [])
      : Promise.resolve([]);
  const anyGrant = (objectType: string) =>
    member
      ? failClosed(
          async () => {
            const { hasGrant } = await auth.hasAnyTypeGrant({
              ...member,
              objectType,
              action: "read",
            });
            return hasGrant;
          },
          false,
        )
      : Promise.resolve(false);

  const [
    grantedSystemIds,
    grantedConfigurationIds,
    publicSystemIds,
    publicConfigurationIds,
    systemGrant,
    configurationGrant,
  ] = await Promise.all([
    granted(catalogResourceTypes.system, candidateSystemIds),
    granted(healthCheckResourceTypes.configuration, candidateConfigurationIds),
    publicOf(catalogResourceTypes.system, candidateSystemIds),
    publicOf(healthCheckResourceTypes.configuration, candidateConfigurationIds),
    anyGrant(catalogResourceTypes.system),
    anyGrant(healthCheckResourceTypes.configuration),
  ]);

  return {
    ...base,
    principal: member ? "member" : "anonymous",
    hasStatusRule: isRuleGranted({ granted: rules, rule: STATUS_RULE }),
    hasSystemReadRule: isRuleGranted({ granted: rules, rule: SYSTEM_READ_RULE }),
    hasAnyGrant: systemGrant || configurationGrant,
    grantedSystemIds,
    grantedConfigurationIds,
    publicSystemIds,
    publicConfigurationIds,
  };
}
