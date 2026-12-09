import { isRuleGranted, qualifyAccessRuleId } from "@checkstack/common";
import { catalogAccess, catalogResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";

/**
 * The calling principal, structurally typed so this helper stays a pure leaf
 * (no backend-api import). `RpcContext["user"]` is assignable to it.
 */
export type CatalogAccessCaller =
  | { type: "user" | "application"; id: string; accessRules?: string[] }
  | { type: "service" }
  | undefined;

/** The slice of the backend `AuthService` the helper needs. */
export interface CatalogAccessAuth {
  getAnonymousAccessRules(): Promise<string[]>;
  listAccessibleObjectIds(params: {
    userId: string;
    userType: "user" | "application";
    objectType: string;
    objectIds: string[];
    action: "read" | "operate" | "manage";
    hasGlobalAccess: boolean;
  }): Promise<string[]>;
  /** Ids of the type that are NOT team-private (anonymous privacy filter). */
  filterPublicObjectIds(params: {
    objectType: string;
    objectIds: string[];
  }): Promise<string[]>;
}

const RULES = {
  system: catalogAccess.system,
  group: catalogAccess.group,
} as const;

/**
 * Narrow catalog system / group ids to the ones the CALLER may `read` or
 * `manage`. Catalog owns systems and groups, so domain plugins that must
 * handler-enforce "can this caller see / manage that system?" (dependency
 * edges, SLO lists, incident / maintenance system additions) delegate here
 * instead of re-deriving the rule.
 *
 * Semantics mirror the `instanceAccess.listKey` post-filter:
 * - service: every id (trusted backend-to-backend call).
 * - anonymous: every NON-private id when the anonymous role holds the rule,
 *   else none (anonymous callers hold no team grants, so a team-private object
 *   is never visible to them).
 * - user / application: the auth service's per-object verdict (global rule OR
 *   team grant; team-private objects stay hidden from global-rule holders who
 *   are not on a granted team).
 *
 * Fails CLOSED: an auth-service error yields an empty set.
 */
export async function filterCatalogIdsForCaller({
  user,
  auth,
  kind,
  action = "read",
  ids,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  kind: "system" | "group";
  action?: "read" | "manage";
  ids: Iterable<string>;
}): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  if (user?.type === "service") return new Set(unique);

  const rule = RULES[kind][action];
  const qualifiedRuleId = qualifyAccessRuleId(pluginMetadata, rule);

  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      const hasGlobal = isRuleGranted({
        granted: anonymousRules,
        rule: qualifiedRuleId,
      });
      if (!hasGlobal) return new Set();
      return new Set(
        await auth.filterPublicObjectIds({
          objectType: catalogResourceTypes[kind],
          objectIds: unique,
        }),
      );
    }
    const rules = user.accessRules ?? [];
    const accessible = await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: catalogResourceTypes[kind],
      objectIds: unique,
      action,
      hasGlobalAccess: isRuleGranted({ granted: rules, rule: qualifiedRuleId }),
    });
    return new Set(accessible);
  } catch {
    // SECURITY: fail closed.
    return new Set();
  }
}

/** System ids present in `next` that were not in `previous`. */
export function addedSystemIds({
  previous,
  next,
}: {
  previous: Iterable<string>;
  next: Iterable<string> | undefined;
}): string[] {
  if (!next) return [];
  const before = new Set(previous);
  return [...new Set(next)].filter((id) => !before.has(id));
}

/**
 * Edit-time counterpart of the `create.parent` gate for resources that
 * reference catalog systems (incidents, maintenances): when an update ATTACHES
 * systems that were not referenced before, the caller must MANAGE each newly
 * attached system, exactly as a parent-gated create requires. Systems already
 * attached need no check (so editing a record whose existing systems the
 * caller cannot manage keeps working), and a caller holding the owning
 * plugin's GLOBAL manage rule (`hasGlobalOverride`, e.g. a global incident
 * manager who may reference any system) is never restricted.
 *
 * Returns the ids the caller may NOT attach (empty = allowed).
 */
export async function findUnattachableSystems({
  user,
  auth,
  previousSystemIds,
  nextSystemIds,
  hasGlobalOverride,
}: {
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  previousSystemIds: Iterable<string>;
  nextSystemIds: Iterable<string> | undefined;
  hasGlobalOverride: boolean;
}): Promise<string[]> {
  const added = addedSystemIds({
    previous: previousSystemIds,
    next: nextSystemIds,
  });
  if (added.length === 0 || hasGlobalOverride) return [];
  const manageable = await filterCatalogIdsForCaller({
    user,
    auth,
    kind: "system",
    action: "manage",
    ids: added,
  });
  return added.filter((id) => !manageable.has(id));
}

/**
 * Whether the caller holds `qualifiedRuleId` GLOBALLY (or the `*` wildcard).
 * Services are trusted; anonymous callers never qualify.
 */
export function callerHasGlobalRule({
  user,
  qualifiedRuleId,
}: {
  user: CatalogAccessCaller;
  qualifiedRuleId: string;
}): boolean {
  if (!user) return false;
  if (user.type === "service") return true;
  const rules = user.accessRules ?? [];
  return isRuleGranted({ granted: rules, rule: qualifiedRuleId });
}
