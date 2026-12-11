import { AccessApi, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { useAccessRules } from "../hooks/useAccessRules";
import { useGatePrincipal as useGatePrincipalHook } from "../hooks/useGatePrincipal";
import { signedInVerdict } from "./signed-in-verdict.logic";
import {
  evaluateGate,
  isAccessRuleSatisfied,
  isUsableGateSatisfied,
  planUsableGate,
  resolveCallGate,
  resolveProcedureGate,
  type AccessRule,
  type Gate,
  type GatePrincipal,
  type ProcedureWithMeta,
  type ResourceType,
} from "@checkstack/common";

/**
 * Stable `canAccess` predicates so consumers can safely list the result in a
 * React effect/memo dependency array without looping. The global/loading cases
 * are module constants; the per-subset case is cached by the accessible-id
 * array's identity - React Query keeps that array referentially stable until the
 * query result actually changes, so the same subset yields the same function.
 * (A hook like `useMemo` can't be used here: these methods are invoked through
 * the `AccessApi` adapter, including outside a render in unit tests.)
 */
const ALWAYS_TRUE = (): boolean => true;
const ALWAYS_FALSE = (): boolean => false;
const canAccessBySubset = new WeakMap<
  readonly string[],
  (id: string) => boolean
>();

/**
 * Unified access API implementation.
 * Uses AccessRule objects for access checks.
 */
export class AuthAccessApi implements AccessApi {
  useAccess(accessRule: AccessRule): { loading: boolean; allowed: boolean } {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { accessRules, loading } = useAccessRules();

    if (loading) {
      return { loading: true, allowed: false };
    }

    // If no user, or user has no access rules, return false
    if (!accessRules || accessRules.length === 0) {
      return { loading: false, allowed: false };
    }

    return {
      loading: false,
      allowed: isAccessRuleSatisfied(accessRules, accessRule),
    };
  }

  /**
   * Shared surface-gate resolver (string-typed): the caller holds the global
   * `accessRule`, OR a team of theirs can create/manage-any object of
   * `objectType` (or `parentType`). Backs both `useCanAccessType` and the
   * contract-derived `useSurfaceAccess`.
   */
  private useTypeSurface(
    accessRule: AccessRule,
    objectType: string,
    parentType?: string,
  ): { loading: boolean; allowed: boolean } {
    // ONE `useAccessRules` serves both the global-RBAC check and the
    // authenticated gate. This hook runs once per gated control - on
    // gate-heavy pages (e.g. a per-row slot filler on the catalog manager)
    // that is once per ROW - so a redundant session/rules observer pair per
    // call multiplies into real allocation churn (see the ExtensionSlot memo
    // note in frontend-api).
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const rulesState = useAccessRules();
    const { accessRules, loading: rulesLoading, isAuthenticated } = rulesState;
    // Global RBAC path grants the surface outright (empty rules never satisfy).
    const globalAllowed =
      !rulesLoading &&
      accessRules.length > 0 &&
      isAccessRuleSatisfied(accessRules, accessRule);

    // Team-derived path: the set of types the caller can create/manage-any of.
    // Only fetched when the global path hasn't already granted access. One small
    // query serves every surface gate on the page (React Query dedupes the key).
    // Anonymous callers never fetch: the procedure is authenticated-only.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const authClient = usePluginClient(AuthApi);
    const { data, isLoading } = authClient.myManageableTypes.useQuery(
      {},
      { enabled: !rulesLoading && !globalAllowed && isAuthenticated },
    );

    if (globalAllowed) return { loading: false, allowed: true };
    if (rulesLoading) return { loading: true, allowed: false };
    const types = new Set(data?.types);
    const allowed =
      types.has(objectType) ||
      (parentType !== undefined && types.has(parentType));
    return { loading: isLoading, allowed };
  }

  useCanAccessType({
    accessRule,
    objectType,
    parentType,
  }: {
    accessRule: AccessRule;
    objectType: ResourceType;
    parentType?: ResourceType;
  }): { loading: boolean; allowed: boolean } {
    return this.useTypeSurface(accessRule, objectType, parentType);
  }

  useSurfaceAccess(
    procedure: ProcedureWithMeta,
  ): { loading: boolean; allowed: boolean } {
    // Derive the surface gate from a REPRESENTATIVE procedure of the page: its
    // access rule + the resource type (and parent type) it touches, straight
    // from the contract. No hand-passed objectType/parentType to drift. Compose
    // by OR-ing several `useSurfaceAccess` calls for a multi-type page.
    const gate = resolveProcedureGate({ procedure });
    if (gate.kind === "noRule") {
      // No rule: every caller the userType admits. Branch fixed per call site
      // (the contract procedure is static), so the hook count stays stable.
      // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
      const { loading, isAuthenticated } = useAccessRules();
      return signedInVerdict({ userType: gate.userType, loading, isAuthenticated });
    }
    return this.useTypeSurface(gate.accessRule, gate.objectType, gate.parentType);
  }

  useGatePrincipal(): { loading: boolean; principal: GatePrincipal } {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    return useGatePrincipalHook();
  }

  useGateAccess(gate: Gate): { loading: boolean; allowed: boolean } {
    // One shared principal, so the hook count is the same whatever the gate
    // is (the route guard is reused as the URL changes). Gates only add ways
    // in, so a gate satisfied by the facts loaded so far is final.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { loading, principal } = useGatePrincipalHook();
    if (evaluateGate({ gate, principal })) {
      return { loading: false, allowed: true };
    }
    return { loading, allowed: false };
  }

  useResourceAccess({
    accessRule,
    objectType,
    resourceIds,
    action = "manage",
  }: {
    accessRule: AccessRule;
    objectType: ResourceType;
    resourceIds: string[];
    action?: "read" | "operate" | "manage";
  }): {
    loading: boolean;
    hasGlobal: boolean;
    canAccess: (id: string) => boolean;
  } {
    // Global RBAC path grants every row at once.
    const global = this.useAccess(accessRule);

    // Team-derived subset — only fetched when the global path hasn't already
    // granted access, and only for the ids actually on screen. Anonymous
    // callers never fetch: the procedure is authenticated-only (a guest holds
    // no team grants), so calling it would just 401.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { isAuthenticated } = useAccessRules();
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const authClient = usePluginClient(AuthApi);
    const ids = [...new Set(resourceIds)];
    const { data, isLoading } = authClient.listMyAccessibleResources.useQuery(
      { objectType, resourceIds: ids, action },
      {
        enabled:
          !global.loading &&
          !global.allowed &&
          isAuthenticated &&
          ids.length > 0,
      },
    );

    const hasGlobal = global.allowed;
    const globalLoading = global.loading;
    const accessibleIds = data?.accessibleIds;
    // `canAccess` MUST be referentially stable: consumers list it in effect /
    // memo dependency arrays (e.g. a ReactFlow node builder that calls
    // setNodes), and a fresh function each render would loop them
    // ("Maximum update depth exceeded"). See the module-level cache note.
    let canAccess: (id: string) => boolean;
    if (hasGlobal) {
      canAccess = ALWAYS_TRUE;
    } else if (globalLoading || !accessibleIds) {
      canAccess = ALWAYS_FALSE;
    } else {
      const cached = canAccessBySubset.get(accessibleIds);
      if (cached) {
        canAccess = cached;
      } else {
        const accessible = new Set(accessibleIds);
        canAccess = (id: string) => accessible.has(id);
        canAccessBySubset.set(accessibleIds, canAccess);
      }
    }

    return {
      loading: hasGlobal ? false : globalLoading ? true : isLoading,
      hasGlobal,
      canAccess,
    };
  }

  useIsAuthenticated(): { loading: boolean; isAuthenticated: boolean } {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { loading, isAuthenticated } = useAccessRules();
    return { loading, isAuthenticated };
  }

  useProcedureAccess(
    procedure: ProcedureWithMeta,
    input?: unknown,
  ): { loading: boolean; allowed: boolean } {
    const userType = procedure["~orpc"].meta.userType;
    // The gate the backend will actually enforce, derived (not hand-picked)
    // from the procedure's contract metadata. Pure + synchronous, so it never
    // affects the hook count below.
    // The CALL gate: a `listFilter` list throws without a readable object.
    const gate = resolveCallGate({ procedure, input });
    // A procedure with no access rule is reachable by every caller its
    // userType admits (e.g. `problems.listProblems`). The branch depends only
    // on the (static) contract procedure, so a call site always takes the same
    // one and its hook count stays stable.
    if (gate.kind === "noRule") {
      // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
      const { loading, isAuthenticated } = useAccessRules();
      return signedInVerdict({ userType, loading, isAuthenticated });
    }

    // Every hook is called UNCONDITIONALLY (stable hook count across renders); each team-derived query is gated to its own mode
    // via `enabled`, so exactly the relevant one fetches - and only when the
    // global RBAC path hasn't already granted access. Anonymous callers never
    // fetch: these procedures are authenticated-only.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const rulesState = useAccessRules();
    const { accessRules, loading: rulesLoading, isAuthenticated } = rulesState;
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const authClient = usePluginClient(AuthApi);

    // The global-RBAC check runs against the gate's access rule (for a
    // parent gate that is the reconstructed PARENT rule). For a
    // `create.parent` gate we ALSO OR in global manage on the parent type, so a
    // global parent-manager is offered the create affordance (mirrors the
    // backend's parent-gated create).
    //
    // A `parent` gate needs BOTH its own rule AND parent access, so each
    // half is resolved separately (global rule, else a team grant on the parent).
    const ownGlobal = isAccessRuleSatisfied(accessRules, gate.accessRule);
    const parentGlobal = gate.parent
      ? isAccessRuleSatisfied(accessRules, gate.parent.accessRule)
      : false;
    const globalAllowed =
      gate.kind === "parentScope"
        ? ownGlobal && parentGlobal
        : ownGlobal ||
          (gate.parentAccessRule !== undefined &&
            isAccessRuleSatisfied(accessRules, gate.parentAccessRule));
    const teamEnabled = !rulesLoading && !globalAllowed && isAuthenticated;

    const createQuery = authClient.canCreate.useQuery(
      {
        objectType: gate.objectType,
        parentType: gate.parentType,
        parentAction: gate.parentAction,
        alsoAcceptCreatorOf: gate.alsoAcceptCreatorOf,
      },
      { enabled: teamEnabled && gate.kind === "create" },
    );
    // `type-scoped`: any team creator/manager grant of the type. `recordScoped`
    // (a bulk-by-parent read): ANY team grant on a concrete parent object at the
    // own rule's team action, so a read-only team member counts - exactly what
    // the backend post-filter requires before it stops throwing FORBIDDEN.
    const typesQuery = authClient.myManageableTypes.useQuery(
      {},
      { enabled: teamEnabled && gate.kind === "typeScoped" },
    );
    const accessibleTypesQuery = authClient.myAccessibleTypes.useQuery(
      { action: gate.action, objectGrantsOnly: true },
      { enabled: teamEnabled && gate.kind === "recordScoped" },
    );
    const parentResourceId = gate.parent?.resourceId ?? gate.resourceId;
    const idResourceIds = parentResourceId ? [parentResourceId] : [];
    // `idParam`: grant on the resource. `parent`: the team grant on the
    // parent that satisfies the procedure's OWN rule (only when it is not held
    // globally).
    const idQuery = authClient.listMyAccessibleResources.useQuery(
      {
        objectType: gate.objectType,
        resourceIds: idResourceIds,
        action: gate.action,
      },
      {
        enabled:
          teamEnabled &&
          idResourceIds.length > 0 &&
          (gate.kind === "idParam" ||
            (gate.kind === "parentScope" && !ownGlobal)),
      },
    );
    // `parent`: access to the parent itself (when its global rule is not
    // held). Same key as `idQuery` when the actions coincide, so it dedupes.
    const parentQuery = authClient.listMyAccessibleResources.useQuery(
      {
        objectType: gate.objectType,
        resourceIds: idResourceIds,
        action: gate.parent?.action ?? gate.action,
      },
      {
        enabled:
          teamEnabled &&
          gate.kind === "parentScope" &&
          !parentGlobal &&
          idResourceIds.length > 0,
      },
    );

    // Post-filtered surfaces (list/record/bulk) have no pre-gate: the server
    // returns the caller's authorized subset. (The parentRecord variant
    // is `recordScoped`: it throws without the own rule or a parent grant.)
    // Post-filtered, but an authenticated-only procedure still admits no guest.
    if (gate.kind === "open") {
      return signedInVerdict({ userType, loading: rulesLoading, isAuthenticated });
    }
    if (rulesLoading) return { loading: true, allowed: false };
    if (globalAllowed) return { loading: false, allowed: true };

    switch (gate.kind) {
      case "global": {
        return { loading: false, allowed: false };
      }
      case "create": {
        return {
          loading: createQuery.isLoading,
          allowed: createQuery.data?.allowed ?? false,
        };
      }
      case "recordScoped": {
        // Own rule not held globally: needs a team grant on a parent object.
        const types = new Set(accessibleTypesQuery.data?.types);
        return {
          loading: accessibleTypesQuery.isLoading,
          allowed: types.has(gate.objectType),
        };
      }
      case "typeScoped": {
        const types = new Set(typesQuery.data?.types);
        const allowed =
          types.has(gate.objectType) ||
          (gate.parentType !== undefined && types.has(gate.parentType));
        return { loading: typesQuery.isLoading, allowed };
      }
      case "parentScope": {
        if (!parentResourceId) return { loading: false, allowed: false };
        const ownOk =
          ownGlobal ||
          new Set(idQuery.data?.accessibleIds).has(parentResourceId);
        const parentOk =
          parentGlobal ||
          new Set(parentQuery.data?.accessibleIds).has(parentResourceId);
        const loading =
          (!ownGlobal && idQuery.isLoading) ||
          (!parentGlobal && parentQuery.isLoading);
        return { loading, allowed: ownOk && parentOk };
      }
      case "idParam": {
        if (!gate.resourceId) return { loading: false, allowed: false };
        const accessible = new Set(idQuery.data?.accessibleIds);
        return {
          loading: idQuery.isLoading,
          allowed: accessible.has(gate.resourceId),
        };
      }
      default: {
        return { loading: false, allowed: false };
      }
    }
  }

  useUsableAccess(
    procedure: ProcedureWithMeta,
  ): { loading: boolean; allowed: boolean } {
    // The same plan the server runs (`planUsableGate`), so the browser and the
    // AI tool agree. Every hook is called unconditionally; each team query is
    // enabled only for its own plan kind and only when the global rule has not
    // already granted access. React Query dedupes identical inputs, so a page of
    // chapters costs a handful of requests, not one per chapter.
    const plan = planUsableGate({ procedure });
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { accessRules, loading: rulesLoading, isAuthenticated } = useAccessRules();
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const authClient = usePluginClient(AuthApi);
    const globalAllowed = isUsableGateSatisfied({
      plan,
      grantedRuleIds: accessRules,
      team: {},
    });
    const teamEnabled = !rulesLoading && !globalAllowed && isAuthenticated;
    const team = plan.team;

    const createQuery = authClient.canCreate.useQuery(
      {
        objectType: team.kind === "create" ? team.objectType : "",
        parentType: team.kind === "create" ? team.parentType : undefined,
        parentAction: team.kind === "create" ? team.parentAction : undefined,
        alsoAcceptCreatorOf:
          team.kind === "create" ? team.alsoAcceptCreatorOf : undefined,
      },
      { enabled: teamEnabled && team.kind === "create" },
    );
    const typesQuery = authClient.myAccessibleTypes.useQuery(
      {
        action: team.kind === "types" ? team.action : undefined,
        objectGrantsOnly:
          team.kind === "types" ? team.objectGrantsOnly : undefined,
      },
      { enabled: teamEnabled && team.kind === "types" },
    );

    if (rulesLoading) return { loading: true, allowed: false };
    if (globalAllowed) return { loading: false, allowed: true };
    if (!isAuthenticated || team.kind === "none") {
      return { loading: false, allowed: false };
    }
    const loading =
      team.kind === "create" ? createQuery.isLoading : typesQuery.isLoading;
    return {
      loading,
      allowed: isUsableGateSatisfied({
        plan,
        grantedRuleIds: accessRules,
        team: {
          canCreate: createQuery.data?.allowed,
          accessibleTypes: typesQuery.data?.types,
        },
      }),
    };
  }
}
