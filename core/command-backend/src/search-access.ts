import type { AuthService, AuthUser } from "@checkstack/backend-api";
import {
  isRuleGranted,
  qualifyAccessRuleId,
  qualifyResourceType,
  type AccessRule,
  type PluginMetadata,
} from "@checkstack/common";

/**
 * Narrow a list of entity ids to the ones the caller may access.
 *
 * Search providers MUST route every entity result through this before
 * returning it: the command palette endpoints are `userType: "public"` with no
 * contract access rule, so the provider is the only place entity visibility can
 * be enforced. The semantics mirror the `instanceAccess.listKey` post-filter of
 * the RPC middleware, so the palette never reveals more than the entity's own
 * list endpoint would:
 *
 * - service callers: everything (trusted backend-to-backend).
 * - anonymous callers: every NON-private entity when the anonymous role holds
 *   the rule (globally readable data), nothing otherwise (they cannot hold team
 *   grants, so a team-private entity is never visible to them).
 * - users / applications: the auth service's per-object verdict, which combines
 *   the global rule with team grants AND hides team-private objects from global
 *   rule holders who are not on a granted team.
 *
 * Fails CLOSED: an auth-service error yields an empty set.
 */
export type FilterAccessibleIds = (params: {
  /** The owning plugin's metadata (qualifies the rule id and resource type). */
  pluginMetadata: Pick<PluginMetadata, "pluginId">;
  /** The access rule guarding the entity (e.g. `catalogAccess.system.read`). */
  rule: Pick<AccessRule, "id" | "resource" | "level">;
  /** Candidate entity ids. */
  ids: string[];
}) => Promise<Set<string>>;

export function createFilterAccessibleIds({
  user,
  auth,
}: {
  user: AuthUser | undefined;
  auth: Pick<
    AuthService,
    | "getAnonymousAccessRules"
    | "listAccessibleObjectIds"
    | "filterPublicObjectIds"
  >;
}): FilterAccessibleIds {
  return async ({ pluginMetadata, rule, ids }) => {
    if (ids.length === 0) return new Set();
    const qualifiedRuleId = qualifyAccessRuleId(pluginMetadata, rule);
    const objectType = qualifyResourceType(
      pluginMetadata.pluginId,
      rule.resource,
    );

    if (user?.type === "service") return new Set(ids);

    try {
      if (!user) {
        const anonymousRules = await auth.getAnonymousAccessRules();
        const hasGlobal = isRuleGranted({
          granted: anonymousRules,
          rule: qualifiedRuleId,
        });
        if (!hasGlobal) return new Set();
        return new Set(
          await auth.filterPublicObjectIds({ objectType, objectIds: ids }),
        );
      }

      const userRules = user.accessRules ?? [];
      const hasGlobalAccess = isRuleGranted({
        granted: userRules,
        rule: qualifiedRuleId,
      });
      const accessible = await auth.listAccessibleObjectIds({
        userId: user.id,
        userType: user.type,
        objectType,
        objectIds: ids,
        action: rule.level === "manage" ? "manage" : "read",
        hasGlobalAccess,
      });
      return new Set(accessible);
    } catch {
      // SECURITY: fail closed.
      return new Set();
    }
  };
}
