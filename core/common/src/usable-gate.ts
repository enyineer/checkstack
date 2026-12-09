import { isAccessRuleSatisfied, type AccessRule, type TeamAccessAction } from "./access-utils";
import { resolveProcedureGate, type ProcedureWithMeta } from "./procedure-gate";

/**
 * "Can this person USE the surface a procedure belongs to, on at least one
 * object?" - the coarse verdict that drives onboarding (the welcome tour) and
 * anything else that asks "is this feature relevant to me?", as opposed to
 * `useProcedureAccess`, which answers "may I call this procedure on THIS
 * input".
 *
 * The verdict is DERIVED from the procedure's contract metadata and always
 * includes the team path, exactly like the real UI gates:
 *
 *  - the global rule (RBAC), or
 *  - a team grant at the procedure's level on ANY object of the resource type
 *    (viewer / responder / editor / owner roles, including types that follow a
 *    system), or
 *  - for a create procedure, the create capability (a team `creator` grant, or
 *    a role on any parent object that the create is gated by).
 *
 * The plan is pure data so the browser (React Query hooks) and the server
 * (`rpcClientAsUser`) run the SAME decision. Never replace it with a bare
 * global-rule check: a team-scoped manager holds no global rule.
 */
export type UsableTeamQuery =
  /** No team path exists: the gate is global-only by contract. */
  | { kind: "none" }
  /** Ask auth `canCreate` with exactly these inputs. */
  | {
      kind: "create";
      objectType: string;
      parentType?: string;
      parentAction?: TeamAccessAction;
      alsoAcceptCreatorOf?: string[];
    }
  /**
   * Ask auth `myAccessibleTypes` for `action`; usable when the result contains
   * any of `types`. `objectGrantsOnly` drops the type-wide `creator` grant for
   * read / operate levels (a creator with no object has nothing to look at).
   */
  | {
      kind: "types";
      action: TeamAccessAction;
      objectGrantsOnly: boolean;
      types: string[];
    };

export interface UsableGatePlan {
  /** Rules that satisfy the gate globally (any one is enough). */
  globalRules: AccessRule[];
  team: UsableTeamQuery;
  /**
   * The procedure declares no access rule: any signed-in user may call it
   * (personal features such as notification subscriptions). Always usable.
   */
  anyUser?: boolean;
  /**
   * The gate is missing or not a contract procedure (a malformed tour step, a
   * plugin built against another version). Never usable, and never an error:
   * a broken gate must hide one feature, not take a page down.
   */
  unusable?: boolean;
}

/** Derive the usable-gate plan of a contract procedure. */
export function planUsableGate({
  procedure,
}: {
  procedure: ProcedureWithMeta;
}): UsableGatePlan {
  if (!procedure?.["~orpc"]?.meta) {
    console.warn(
      "[usable-gate] a gate is not a contract procedure; treating it as not usable",
    );
    return { globalRules: [], team: { kind: "none" }, unusable: true };
  }
  if ((procedure["~orpc"].meta.access ?? []).length === 0) {
    return { globalRules: [], team: { kind: "none" }, anyUser: true };
  }
  const gate = resolveProcedureGate({ procedure });
  const globalRules: AccessRule[] = [gate.accessRule];
  if (gate.kind === "global") return { globalRules, team: { kind: "none" } };
  if (gate.kind === "create") {
    if (gate.parentAccessRule) globalRules.push(gate.parentAccessRule);
    return {
      globalRules,
      team: {
        kind: "create",
        objectType: gate.objectType,
        parentType: gate.parentType,
        parentAction: gate.parentAction,
        alsoAcceptCreatorOf: gate.alsoAcceptCreatorOf,
      },
    };
  }
  return {
    globalRules,
    team: {
      kind: "types",
      action: gate.action,
      objectGrantsOnly: gate.action !== "manage",
      types: [gate.objectType],
    },
  };
}

/** The team-side answers a caller fetched for a plan (all optional until loaded). */
export interface UsableTeamAnswers {
  /** `canCreate.allowed`, for a `create` plan. */
  canCreate?: boolean;
  /** `myAccessibleTypes.types`, for a `types` plan. */
  accessibleTypes?: readonly string[];
}

/** Decide a plan: the global rule, else the team path. */
export function isUsableGateSatisfied({
  plan,
  grantedRuleIds,
  team,
}: {
  plan: UsableGatePlan;
  grantedRuleIds: readonly string[];
  team: UsableTeamAnswers;
}): boolean {
  if (plan.anyUser) return true;
  if (plan.globalRules.some((rule) => isAccessRuleSatisfied(grantedRuleIds, rule))) {
    return true;
  }
  switch (plan.team.kind) {
    case "none": {
      return false;
    }
    case "create": {
      return team.canCreate === true;
    }
    case "types": {
      const held = new Set(team.accessibleTypes);
      return plan.team.types.some((type) => held.has(type));
    }
  }
}
