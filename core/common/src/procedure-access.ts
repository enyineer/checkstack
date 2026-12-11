import { isAccessRuleSatisfied, type AccessRule } from "./access-utils";
import {
  procedureNeedsSignIn,
  resolveCallGate,
  type ProcedureGate,
  type ProcedureWithMeta,
} from "./procedure-gate";

/**
 * THE procedure-access evaluator of the frontend: "may this caller call this
 * procedure (with this input)?". Both the real access API (auth-frontend,
 * which loads the team facts from the server) and the test persona API
 * (test-utils-frontend, which derives them from a persona) run this ONE pure
 * function, so a test persona can never admit (or refuse) a caller the real
 * app treats differently. The split is:
 *
 * 1. {@link planProcedureAccess}: from the contract metadata, the input and the
 *    caller's global rules, which team facts (if any) are needed.
 * 2. The caller loads those facts (server queries, or a persona).
 * 3. {@link decideProcedureAccess}: the verdict.
 *
 * It never throws: a procedure without an access rule is decided by its user
 * type alone (a guest is refused a signed-in-only procedure), a `listFilter`
 * read without a readable object is a post-filtered ("open") surface.
 */

/** Team facts a verdict may need, each loaded only when the plan asks for it. */
export interface ProcedureAccessFetch {
  /** `auth.canCreate` with this input. */
  canCreate?: {
    objectType: string;
    parentType?: string;
    parentAction?: ProcedureGate["parentAction"];
    alsoAcceptCreatorOf?: string[];
  };
  /** `auth.myManageableTypes` (types a team may create / manage any of). */
  manageableTypes?: true;
  /** `auth.myAccessibleTypes` with object grants only, at this action. */
  accessibleTypes?: { action: ProcedureGate["action"] };
  /** `auth.listMyAccessibleResources` for the gate's OWN rule. */
  accessibleIds?: {
    objectType: string;
    resourceIds: string[];
    action: ProcedureGate["action"];
  };
  /** `auth.listMyAccessibleResources` for the PARENT half of a parent gate. */
  parentAccessibleIds?: {
    objectType: string;
    resourceIds: string[];
    action: ProcedureGate["action"];
  };
}

export interface ProcedureAccessPlan {
  needsSignIn: boolean;
  /** No access rule: decided by the user type alone. */
  ruleless: boolean;
  /** The call gate (undefined for a ruleless procedure). */
  gate: ProcedureGate | undefined;
  /** The caller holds the gate's own rule globally. */
  ownGlobal: boolean;
  /** The caller holds the parent half's rule globally (parent gates). */
  parentGlobal: boolean;
  /** The global rules alone authorize the call. */
  globalAllowed: boolean;
  /** The team facts to load. Empty when the verdict needs none. */
  fetch: ProcedureAccessFetch;
}

/** A loaded (or loading) team fact. `value` is undefined until it loads. */
export interface ProcedureAccessFact<T> {
  loading: boolean;
  value: T | undefined;
}

export interface ProcedureAccessFacts {
  /** The caller's global rules are still loading. */
  rulesLoading: boolean;
  isAuthenticated: boolean;
  canCreate?: ProcedureAccessFact<boolean>;
  manageableTypes?: ProcedureAccessFact<readonly string[]>;
  accessibleTypes?: ProcedureAccessFact<readonly string[]>;
  accessibleIds?: ProcedureAccessFact<readonly string[]>;
  parentAccessibleIds?: ProcedureAccessFact<readonly string[]>;
}

export interface ProcedureAccessVerdict {
  loading: boolean;
  allowed: boolean;
  /**
   * The verdict rests on a global rule (or the procedure has none), so a
   * filtered read returns everything; `false` means a team grant admits the
   * caller and the read is filtered to what their teams can see.
   */
  viaGlobalRule?: boolean;
}

/** Step 1: what the verdict needs. PURE. */
export function planProcedureAccess({
  procedure,
  input,
  accessRules,
  rulesLoading,
  isAuthenticated,
}: {
  procedure: ProcedureWithMeta;
  input?: unknown;
  accessRules: readonly string[];
  rulesLoading: boolean;
  isAuthenticated: boolean;
}): ProcedureAccessPlan {
  const needsSignIn = procedureNeedsSignIn({ procedure });
  const gate = resolveCallGate({ procedure, input });
  // No access rule: decided by the user type alone (no rule, no team facts).
  if (gate.kind === "noRule") {
    return {
      needsSignIn,
      ruleless: true,
      gate: undefined,
      ownGlobal: false,
      parentGlobal: false,
      globalAllowed: false,
      fetch: {},
    };
  }
  const holds = (rule: AccessRule): boolean =>
    isAccessRuleSatisfied([...accessRules], rule);
  const ownGlobal = holds(gate.accessRule);
  const parentGlobal = gate.parent ? holds(gate.parent.accessRule) : false;
  const globalAllowed =
    gate.kind === "parentScope"
      ? ownGlobal && parentGlobal
      : ownGlobal ||
        (gate.parentAccessRule !== undefined && holds(gate.parentAccessRule));
  const fetch: ProcedureAccessFetch = {};
  // Team facts are loaded only for a signed-in caller whose global rules have
  // loaded and do not already decide (a guest holds no team grants).
  if (!rulesLoading && !globalAllowed && isAuthenticated) {
    const parentResourceId = gate.parent?.resourceId ?? gate.resourceId;
    const resourceIds = parentResourceId ? [parentResourceId] : [];
    switch (gate.kind) {
      case "create": {
        fetch.canCreate = {
          objectType: gate.objectType,
          parentType: gate.parentType,
          parentAction: gate.parentAction,
          alsoAcceptCreatorOf: gate.alsoAcceptCreatorOf,
        };
        break;
      }
      case "typeScoped": {
        fetch.manageableTypes = true;
        break;
      }
      case "recordScoped": {
        fetch.accessibleTypes = { action: gate.action };
        break;
      }
      case "idParam": {
        if (resourceIds.length > 0) {
          fetch.accessibleIds = {
            objectType: gate.objectType,
            resourceIds,
            action: gate.action,
          };
        }
        break;
      }
      case "parentScope": {
        if (resourceIds.length > 0 && !ownGlobal) {
          fetch.accessibleIds = {
            objectType: gate.objectType,
            resourceIds,
            action: gate.action,
          };
        }
        if (resourceIds.length > 0 && !parentGlobal) {
          fetch.parentAccessibleIds = {
            objectType: gate.objectType,
            resourceIds,
            action: gate.parent?.action ?? gate.action,
          };
        }
        break;
      }
      default: {
        break;
      }
    }
  }
  return { needsSignIn, ruleless: false, gate, ownGlobal, parentGlobal, globalAllowed, fetch };
}

/** Step 3: the verdict from the plan and the loaded facts. PURE. */
export function decideProcedureAccess({
  plan,
  facts,
}: {
  plan: ProcedureAccessPlan;
  facts: ProcedureAccessFacts;
}): ProcedureAccessVerdict {
  // A signed-in-only procedure is refused for a guest before any rule is
  // checked (the anonymous role's rules do not open it).
  if (plan.needsSignIn && facts.rulesLoading) return { loading: true, allowed: false };
  if (plan.needsSignIn && !facts.isAuthenticated) return { loading: false, allowed: false };
  const gate = plan.gate;
  if (plan.ruleless || !gate) return { loading: false, allowed: true, viaGlobalRule: true };
  // Post-filtered surfaces (list / record / bulk) have no pre-gate: the server
  // returns the caller's authorized subset.
  if (gate.kind === "open") {
    return { loading: false, allowed: true, viaGlobalRule: plan.ownGlobal };
  }
  if (facts.rulesLoading) return { loading: true, allowed: false };
  if (plan.globalAllowed) return { loading: false, allowed: true, viaGlobalRule: true };

  const team = { loading: false, allowed: false, viaGlobalRule: false };
  switch (gate.kind) {
    case "create": {
      return {
        ...team,
        loading: facts.canCreate?.loading ?? false,
        allowed: facts.canCreate?.value ?? false,
      };
    }
    case "typeScoped": {
      const types = new Set(facts.manageableTypes?.value);
      return {
        ...team,
        loading: facts.manageableTypes?.loading ?? false,
        allowed:
          types.has(gate.objectType) ||
          (gate.parentType !== undefined && types.has(gate.parentType)),
      };
    }
    case "recordScoped": {
      // Own rule not held globally: needs a team grant on a parent object.
      const types = new Set(facts.accessibleTypes?.value);
      return {
        ...team,
        loading: facts.accessibleTypes?.loading ?? false,
        allowed: types.has(gate.objectType),
      };
    }
    case "idParam": {
      if (!gate.resourceId) return team;
      return {
        ...team,
        loading: facts.accessibleIds?.loading ?? false,
        allowed: new Set(facts.accessibleIds?.value).has(gate.resourceId),
      };
    }
    case "parentScope": {
      const parentResourceId = gate.parent?.resourceId ?? gate.resourceId;
      if (!parentResourceId) return team;
      const ownOk =
        plan.ownGlobal || new Set(facts.accessibleIds?.value).has(parentResourceId);
      const parentOk =
        plan.parentGlobal ||
        new Set(facts.parentAccessibleIds?.value).has(parentResourceId);
      const loading =
        (!plan.ownGlobal && (facts.accessibleIds?.loading ?? false)) ||
        (!plan.parentGlobal && (facts.parentAccessibleIds?.loading ?? false));
      return { ...team, loading, allowed: ownOk && parentOk };
    }
    default: {
      // "global": the rule is the only way in.
      return team;
    }
  }
}
