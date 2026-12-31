/**
 * What an automation's service account (`runAs`) may do.
 *
 * An action that writes through its own plugin's service, not through the
 * bounded `rpcClient`, passes no RPC middleware, so it has to ask here before
 * it writes. The answers are the ones the middleware gives the same service
 * account: a global rule OR a team grant on the object, an object marked
 * private only through a grant. An answer that cannot be read is an error, never
 * "may not": a step then fails, and an event is delivered again.
 *
 * Every such action calls {@link runAsProblems} first in BOTH `execute` and
 * `dryRun`, before it looks anything up, so a refused step tells nothing about
 * what exists.
 */
import type { ApplicationUser, AuthService } from "@checkstack/backend-api";
import {
  isRuleGranted,
  qualifyResourceType,
  teamActionForLevel,
  type AccessRule,
  type ResourceType,
} from "@checkstack/common";

/** The ids one auth call may carry (the contract's own limit). */
const MAX_IDS_PER_CALL = 500;

/** The parts of an {@link AccessRule} a check needs. */
export type RunAsRule = Pick<
  AccessRule,
  | "pluginId"
  | "resource"
  | "level"
  | "qualifiedId"
  | "resourceLabel"
  | "resourceLabelPlural"
>;

/** Something the service account must be allowed to do. */
export interface RunAsRequirement {
  rule: RunAsRule;
  /** Every one of these must be accessible. */
  ids: readonly string[];
  /**
   * The type `ids` belong to, when it is not the rule's own: a record guarded
   * by its parent (`{ by: "parent" }` in the contract), such as a health check
   * assignment guarded by its system. The global rule or a team role on the
   * parent allows it.
   */
  parentType?: ResourceType;
  /**
   * The step creates an object about the `parentType` objects `ids`. As for
   * `{ by: "create", parent }`, the parent's own global rule of the same level
   * then allows it too.
   */
  creates?: true;
  /**
   * Only the global rule meets it, for every id or for none. For objects whose
   * reads are gated by a rule alone, so a team role does not count.
   */
  globalRule?: true;
}

/** The service account of a run and what it may access. */
export interface RunAsAccess {
  readonly principal: ApplicationUser;
  /** Whether the account holds `rule` (a qualified id) globally. */
  holdsRule(args: { rule: string }): boolean;
  /**
   * The subset of the requirement's `ids` it is met for. Throws when that cannot
   * be read, so nobody mistakes an outage for missing access.
   */
  accessibleIds(requirement: RunAsRequirement): Promise<Set<string>>;
}

export function createRunAsAccess({
  principal,
  auth,
}: {
  principal: ApplicationUser;
  /**
   * Must throw on an error, like the RPC client of the auth plugin. The core
   * `AuthService` answers "nothing" instead: do not pass it here.
   */
  auth: Pick<AuthService, "listAccessibleObjectIds">;
}): RunAsAccess {
  const holdsRule = ({ rule }: { rule: string }): boolean =>
    isRuleGranted({ granted: principal.accessRules ?? [], rule });

  return {
    principal,
    holdsRule,
    async accessibleIds({ rule, ids, parentType, creates, globalRule }) {
      if (globalRule) {
        return new Set(holdsRule({ rule: rule.qualifiedId }) ? ids : []);
      }
      const action = teamActionForLevel({ level: rule.level });
      const objectType =
        parentType ??
        qualifyResourceType({ pluginId: rule.pluginId, resource: rule.resource });
      const hasGlobalAccess =
        holdsRule({ rule: rule.qualifiedId }) ||
        (creates === true && holdsRule({ rule: `${objectType}.${action}` }));
      const unique = [...new Set(ids)];
      const accessible = new Set<string>();
      for (let start = 0; start < unique.length; start += MAX_IDS_PER_CALL) {
        const found = await auth.listAccessibleObjectIds({
          userId: principal.id,
          userType: "application",
          objectType,
          objectIds: unique.slice(start, start + MAX_IDS_PER_CALL),
          action,
          hasGlobalAccess,
        });
        for (const id of found) accessible.add(id);
      }
      return accessible;
    },
  };
}

/** What a step says when there is no service account to check. */
export const NO_RUN_AS_PROBLEM =
  "The automation has no service account whose permissions can be checked. Pick one under Run as.";

/**
 * Every requirement the run's service account does not meet, as sentences for
 * the step's error (empty: allowed). A step without a service account is
 * refused. An object that is gone and one that is hidden read the same.
 */
export async function runAsProblems({
  runAsAccess,
  requires,
}: {
  runAsAccess: RunAsAccess | undefined;
  requires: readonly RunAsRequirement[];
}): Promise<string[]> {
  if (!runAsAccess) return [NO_RUN_AS_PROBLEM];
  const account = `the service account "${runAsAccess.principal.name}"`;
  const problems: string[] = [];
  for (const requirement of requires) {
    const { rule, parentType } = requirement;
    const accessible = await runAsAccess.accessibleIds(requirement);
    if (requirement.globalRule) {
      if (requirement.ids.some((id) => !accessible.has(id))) {
        problems.push(
          `Not allowed: ${account} needs the access rule ${rule.qualifiedId}.`,
        );
      }
      continue;
    }
    const needs = `(needs ${rule.qualifiedId}, or a team role on it)`;
    // One problem however many ids are refused: the sentence names no id.
    if (requirement.ids.some((id) => !accessible.has(id))) {
      problems.push(
        parentType
          ? `Not allowed: ${account} may not ${rule.level} ${rule.resourceLabelPlural.toLowerCase()} for one of the chosen items ${needs}.`
          : `A chosen ${rule.resourceLabel.toLowerCase()} was not found, or ${account} may not ${rule.level} it ${needs}.`,
      );
    }
  }
  return problems;
}

/** The failed step result for `problems`, or undefined when there are none. */
export function refusedBy({
  problems,
}: {
  problems: readonly string[];
}): { ok: false; error: string } | undefined {
  return problems.length === 0
    ? undefined
    : { ok: false, error: problems.join(" ") };
}
