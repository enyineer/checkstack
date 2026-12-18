import type { AuthUser } from "@checkstack/backend-api";
import { isAccessRuleSatisfied } from "@checkstack/common";
import {
  TRIAGE_SYSTEM_RESOURCE_TYPE,
  triageAccess,
} from "@checkstack/triage-common";
import {
  isGuestPrincipal,
  principalGrantedRuleIds,
  type SystemAccessResolver,
} from "@checkstack/triage-backend-api";

/** The systems an issue read may list, and whether they were narrowed. */
export interface IssueScope {
  /** `null` = the directory cannot tell (no catalog): no system narrowing. */
  systemIds: Set<string> | null;
  /**
   * True when the caller reads issues through TEAM grants (no global issues
   * rule).
   */
  teamScoped: boolean;
  /**
   * True when `systemIds` is the caller's WHOLE team-granted set (the
   * directory enumerated the readable systems), so its size is the scope
   * size. False when only the `candidateIds` could be checked.
   */
  enumerated: boolean;
}

/**
 * Which systems a principal may see issues for (handler-enforced half of the
 * `getIssues` / `getIssueCount` authorization; the contract's `parentRecord`
 * on `catalog.system` enforces the same rule on `systemStatuses`):
 *
 * - the issues rule held globally (or a service, which holds `*`): every
 *   system the caller may read (`readable`);
 * - a user or application without it: only the systems a TEAM grant lets it
 *   read (the rule satisfied through a team grant on the system), never a
 *   system it reads only through a global catalog rule;
 * - a guest without the rule: nothing (the router refuses it first).
 *
 * Without a directory (`readable` is `null`) the `candidateIds` (the systems
 * with an issue) are checked instead, so the answer is still exact for them.
 */
export async function issueScopeSystemIds({
  principal,
  readable,
  candidateIds,
  resolver,
}: {
  principal: AuthUser;
  /** Systems the caller may read; `null` = the directory cannot tell. */
  readable: Set<string> | null;
  /** Systems to check when `readable` is `null` (the ones with an issue). */
  candidateIds: Iterable<string>;
  resolver: SystemAccessResolver;
}): Promise<IssueScope> {
  if (
    isAccessRuleSatisfied(principalGrantedRuleIds(principal), triageAccess.issues)
  ) {
    return { systemIds: readable, teamScoped: false, enumerated: false };
  }
  if (
    (principal.type !== "user" && principal.type !== "application") ||
    isGuestPrincipal(principal)
  ) {
    return { systemIds: new Set(), teamScoped: true, enumerated: true };
  }
  const ids = readable ? [...readable] : [...new Set(candidateIds)];
  if (ids.length === 0) {
    return { systemIds: new Set(), teamScoped: true, enumerated: !!readable };
  }
  const granted = new Set(
    await resolver.accessibleSystemIds({
      userId: principal.id,
      userType: principal.type,
      resourceType: TRIAGE_SYSTEM_RESOURCE_TYPE,
      systemIds: ids,
      action: "read",
      hasGlobalAccess: false,
    }),
  );
  return {
    systemIds: new Set(ids.filter((id) => granted.has(id))),
    teamScoped: true,
    enumerated: !!readable,
  };
}
