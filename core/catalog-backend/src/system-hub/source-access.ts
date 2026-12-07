import {
  qualifyAccessRuleId,
  qualifyResourceType,
} from "@checkstack/common";
import type {
  CatalogAccessAuth,
  CatalogAccessCaller,
} from "@checkstack/catalog-common";
import type { SystemHubSourceAccess } from "./extension-point";

/**
 * Handler-enforced per-source gate of the system hub reads (pinned by
 * `source-access.test.ts`). The hub procedures already require `catalog.system`
 * read on the system (`instanceAccess.idParam`); this decides, per contributed
 * source, whether the caller may ALSO read that source for this system, with
 * exactly the semantics of the domain's own per-system endpoint:
 *
 * - `{ kind: "system" }` (the domain endpoint is `parentScope` on
 *   `catalog.system`): always readable here, since system read is enforced.
 * - `{ kind: "rule", rule }` (the domain endpoint is `idParam: "systemId"` on
 *   its own rule):
 *   - service: trusted, readable;
 *   - anonymous: the anonymous role holds the rule (or `*`) AND the system is
 *     not team-private for that type;
 *   - user / application: the auth service's verdict for the rule's resource
 *     type and the system id (global rule OR a team grant on the system).
 *
 * Fails CLOSED: an auth-service error means "not readable".
 */
export async function resolveSourceAccess({
  access,
  user,
  auth,
  systemId,
}: {
  access: SystemHubSourceAccess;
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  systemId: string;
}): Promise<boolean> {
  if (access.kind === "system") return true;
  if (user?.type === "service") return true;

  const { rule } = access;
  const qualifiedRuleId = qualifyAccessRuleId(
    { pluginId: rule.pluginId },
    rule,
  );
  const objectType = qualifyResourceType(rule.pluginId, rule.resource);

  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      const hasGlobal =
        anonymousRules.includes("*") || anonymousRules.includes(qualifiedRuleId);
      if (!hasGlobal) return false;
      const visible = await auth.filterPublicObjectIds({
        objectType,
        objectIds: [systemId],
      });
      return visible.includes(systemId);
    }
    const rules = user.accessRules ?? [];
    const accessible = await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType,
      objectIds: [systemId],
      action: rule.level === "manage" ? "manage" : "read",
      hasGlobalAccess: rules.includes("*") || rules.includes(qualifiedRuleId),
    });
    return accessible.includes(systemId);
  } catch {
    // SECURITY: fail closed.
    return false;
  }
}
