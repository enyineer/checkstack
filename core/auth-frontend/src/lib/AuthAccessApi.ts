import { AccessApi, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import { useAccessRules } from "../hooks/useAccessRules";
import { useGatePrincipal as useGatePrincipalHook } from "../hooks/useGatePrincipal";
import {
  evaluateGate,
  isAccessRuleSatisfied,
  isUsableGateSatisfied,
  planUsableGate,
  decideProcedureAccess,
  planProcedureAccess,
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
/** @perCopy a cache of derived functions. */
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
    const { data, isLoading } = authClient.myManageableTypes.useAccessFactQuery(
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
      // No rule: the shared evaluator admits every caller the userType does.
      // The branch is fixed per call site (the contract procedure is static),
      // so the hook count stays stable.
      // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
      const { accessRules, loading, isAuthenticated } = useAccessRules();
      return decideProcedureAccess({
        plan: planProcedureAccess({
          procedure,
          accessRules,
          rulesLoading: loading,
          isAuthenticated,
        }),
        facts: { rulesLoading: loading, isAuthenticated },
      });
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
    const { data, isLoading } = authClient.listMyAccessibleResources.useAccessFactQuery(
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
  ): { loading: boolean; allowed: boolean; viaGlobalRule?: boolean } {
    // The ONE evaluator shared with the test persona API
    // (`planProcedureAccess` / `decideProcedureAccess` in @checkstack/common):
    // the plan says which team facts the verdict needs, this adapter loads
    // them, and the pure decision gives the verdict. A procedure without a
    // rule is decided by its user type (a guest is refused a signed-in-only
    // one); it never throws.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const { accessRules, loading: rulesLoading, isAuthenticated } = useAccessRules();
    const plan = planProcedureAccess({
      procedure,
      input,
      accessRules,
      rulesLoading,
      isAuthenticated,
    });
    const { fetch } = plan;

    // Every hook is called UNCONDITIONALLY (stable hook count across
    // renders); each team query is enabled only when the plan asks for it.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- Class adapter delegates to hook; consumed as API, not a component
    const authClient = usePluginClient(AuthApi);
    const createQuery = authClient.canCreate.useAccessFactQuery(
      fetch.canCreate ?? { objectType: "" },
      { enabled: fetch.canCreate !== undefined },
    );
    const typesQuery = authClient.myManageableTypes.useAccessFactQuery(
      {},
      { enabled: fetch.manageableTypes === true },
    );
    const accessibleTypesQuery = authClient.myAccessibleTypes.useAccessFactQuery(
      { action: fetch.accessibleTypes?.action ?? "read", objectGrantsOnly: true },
      { enabled: fetch.accessibleTypes !== undefined },
    );
    const idQuery = authClient.listMyAccessibleResources.useAccessFactQuery(
      fetch.accessibleIds ?? { objectType: "", resourceIds: [], action: "read" },
      { enabled: fetch.accessibleIds !== undefined },
    );
    // Same key as `idQuery` when the actions coincide, so it dedupes.
    const parentQuery = authClient.listMyAccessibleResources.useAccessFactQuery(
      fetch.parentAccessibleIds ?? { objectType: "", resourceIds: [], action: "read" },
      { enabled: fetch.parentAccessibleIds !== undefined },
    );

    return decideProcedureAccess({
      plan,
      facts: {
        rulesLoading,
        isAuthenticated,
        canCreate: { loading: createQuery.isLoading, value: createQuery.data?.allowed },
        manageableTypes: { loading: typesQuery.isLoading, value: typesQuery.data?.types },
        accessibleTypes: {
          loading: accessibleTypesQuery.isLoading,
          value: accessibleTypesQuery.data?.types,
        },
        accessibleIds: { loading: idQuery.isLoading, value: idQuery.data?.accessibleIds },
        parentAccessibleIds: {
          loading: parentQuery.isLoading,
          value: parentQuery.data?.accessibleIds,
        },
      },
    });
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

    const createQuery = authClient.canCreate.useAccessFactQuery(
      {
        objectType: team.kind === "create" ? team.objectType : "",
        parentType: team.kind === "create" ? team.parentType : undefined,
        parentAction: team.kind === "create" ? team.parentAction : undefined,
        alsoAcceptCreatorOf:
          team.kind === "create" ? team.alsoAcceptCreatorOf : undefined,
      },
      { enabled: teamEnabled && team.kind === "create" },
    );
    const typesQuery = authClient.myAccessibleTypes.useAccessFactQuery(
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
