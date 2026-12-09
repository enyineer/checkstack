import {
  isRuleGranted,
  qualifyAccessRuleId,
  qualifyResourceType,
  type AccessRule,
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
 * - `{ kind: "delegated" }`: the contributor reads nothing through the hub
 *   (change feed only), so there is nothing to gate.
 * - `{ kind: "system", rule }` (the domain endpoint is `parentScope` on
 *   `catalog.system`): system read is already enforced by the procedure; the
 *   caller must ALSO hold the feature's read `rule` globally, or hold a team
 *   grant on the system itself (what the parentScope endpoint accepts). System
 *   read alone is NOT enough: a role with `catalog.system.read` but without
 *   e.g. `incident.incident.read` must not see incidents through the hub.
 *   - service: trusted;
 *   - anonymous: the anonymous role holds the rule (or `*`);
 *   - user / application: global rule, or a team grant on the system.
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
  if (access.kind === "delegated") return true;
  if (user?.type === "service") return true;

  if (access.kind === "system") {
    return resolveSystemScopedAccess({
      rule: access.rule,
      user,
      auth,
      systemId,
    });
  }

  const { rule } = access;
  const qualifiedRuleId = qualifyAccessRuleId(
    { pluginId: rule.pluginId },
    rule,
  );
  const objectType = qualifyResourceType(rule.pluginId, rule.resource);

  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      const hasGlobal = isRuleGranted({
        granted: anonymousRules,
        rule: qualifiedRuleId,
      });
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
      hasGlobalAccess: isRuleGranted({ granted: rules, rule: qualifiedRuleId }),
    });
    return accessible.includes(systemId);
  } catch {
    // SECURITY: fail closed.
    return false;
  }
}

/**
 * `{ kind: "system" }` verdict: feature rule held globally, or a team grant on
 * the system (the `parentScope` semantics of the domain's per-system endpoint).
 * Fails closed.
 */
async function resolveSystemScopedAccess({
  rule,
  user,
  auth,
  systemId,
}: {
  rule: AccessRule;
  user: CatalogAccessCaller;
  auth: CatalogAccessAuth;
  systemId: string;
}): Promise<boolean> {
  const qualifiedRuleId = qualifyAccessRuleId({ pluginId: rule.pluginId }, rule);
  if (user?.type === "service") return true;
  try {
    if (!user) {
      const anonymousRules = await auth.getAnonymousAccessRules();
      return isRuleGranted({ granted: anonymousRules, rule: qualifiedRuleId });
    }
    const rules = user.accessRules ?? [];
    if (isRuleGranted({ granted: rules, rule: qualifiedRuleId })) return true;
    // No global feature rule: only a team grant on THIS system admits.
    const granted = await auth.listAccessibleObjectIds({
      userId: user.id,
      userType: user.type,
      objectType: "catalog.system",
      objectIds: [systemId],
      action: "read",
      hasGlobalAccess: false,
    });
    return granted.includes(systemId);
  } catch {
    // SECURITY: fail closed.
    return false;
  }
}
