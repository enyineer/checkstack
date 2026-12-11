import {
  evaluateGate,
  isAccessRuleSatisfied,
  isUsableGateSatisfied,
  planUsableGate,
  resolveCallGate,
  userTypeNeedsAuth,
  resolveProcedureGate,
  type AccessRule,
  type Gate,
  type GatePrincipal,
  type ProcedureWithMeta,
  type ResourceType,
} from "@checkstack/common";
import type { AccessApi } from "@checkstack/frontend-api";

/**
 * WHO views a page in a test: the facts the app shell derives from the session
 * (global rules, team membership, the types a team grant lets them manage, the
 * objects a team grant covers). Build one with the `*Persona` helpers and hand
 * it to `renderPlugin({ as })`.
 */
export interface Persona {
  /** Shown in failure messages. */
  name: string;
  /** What every gate (`evaluateGate`) is evaluated against. */
  principal: GatePrincipal;
  /**
   * Object ids a team grant covers, by qualified resource type
   * (`"catalog.system": ["s1"]`). Drives per-row verdicts (`useResourceAccess`)
   * and `idParam` procedure gates.
   */
  accessibleIds: Readonly<Record<string, readonly string[]>>;
  /** Whether a team `creator` grant lets the persona create (`canCreate`). */
  canCreate: boolean;
}

const NO_RULES: readonly string[] = [];

const allowed = (value: boolean) => ({ loading: false, allowed: value });

function principalOf({
  signedIn,
  rules,
  inTeam,
  managesTeam,
  manageableTypes,
}: {
  signedIn: boolean;
  rules: readonly string[];
  inTeam: boolean;
  managesTeam: boolean;
  manageableTypes: readonly string[];
}): GatePrincipal {
  return {
    isAuthenticated: signedIn,
    accessRules: rules,
    isInAnyTeam: inTeam,
    managesAnyTeam: managesTeam,
    manageableTypes: new Set(manageableTypes),
  };
}

/** A signed-in user holding every rule (`"*"`), as the dev admin does. */
export function adminPersona(): Persona {
  return {
    name: "admin",
    principal: principalOf({
      signedIn: true,
      rules: ["*"],
      inTeam: true,
      managesTeam: true,
      manageableTypes: [],
    }),
    accessibleIds: {},
    canCreate: true,
  };
}

/**
 * A signed-in user holding the given global rules (qualified ids such as
 * `catalog.system.read`). With none, a signed-in user who may read nothing.
 */
export function userPersona({
  rules = NO_RULES,
  name = "user",
}: { rules?: readonly string[]; name?: string } = {}): Persona {
  return {
    name,
    principal: principalOf({
      signedIn: true,
      rules,
      inTeam: false,
      managesTeam: false,
      manageableTypes: [],
    }),
    accessibleIds: {},
    canCreate: false,
  };
}

/**
 * A team-scoped user: no global rule (unless `rules` says so), a member of a
 * team that holds grants. `manageableTypes` are the qualified types the team
 * may create or manage, `accessibleIds` the objects it holds a role on.
 */
export function teamPersona({
  rules = NO_RULES,
  manageableTypes = [],
  accessibleIds = {},
  canCreate = false,
  manager = false,
  name = "team member",
}: {
  rules?: readonly string[];
  manageableTypes?: readonly string[];
  accessibleIds?: Readonly<Record<string, readonly string[]>>;
  canCreate?: boolean;
  /** The user manages (not just belongs to) a team. */
  manager?: boolean;
  name?: string;
} = {}): Persona {
  return {
    name,
    principal: principalOf({
      signedIn: true,
      rules,
      inTeam: true,
      managesTeam: manager,
      manageableTypes,
    }),
    accessibleIds,
    canCreate,
  };
}

/** Nobody signed in. Public pages and `{ public }` gates still admit them. */
export function guestPersona({
  rules = NO_RULES,
}: { rules?: readonly string[] } = {}): Persona {
  return {
    name: "guest",
    principal: principalOf({
      signedIn: false,
      rules,
      inTeam: false,
      managesTeam: false,
      manageableTypes: [],
    }),
    accessibleIds: {},
    canCreate: false,
  };
}

/**
 * The `core.access` API the app shell serves, derived from a persona with the
 * REAL gate evaluators (`evaluateGate`, `resolveProcedureGate`,
 * `planUsableGate`), so a control is shown or hidden for the same reason it is
 * in the app: the procedure's contract metadata, not a test-side guess.
 */
export function createPersonaAccessApi({
  persona,
}: {
  persona: Persona;
}): AccessApi {
  const { principal } = persona;
  const holds = (rule: AccessRule): boolean =>
    isAccessRuleSatisfied(principal.accessRules, rule);
  const teamHasType = (type: string | undefined): boolean =>
    type !== undefined && principal.manageableTypes.has(type);
  const holdsObject = ({
    objectType,
    id,
  }: {
    objectType: string;
    id: string | undefined;
  }): boolean =>
    id !== undefined && (persona.accessibleIds[objectType] ?? []).includes(id);

  const procedureAllowed = ({
    procedure,
    input,
  }: {
    procedure: ProcedureWithMeta;
    input?: unknown;
  }): boolean => {
    const gate = resolveCallGate({ procedure, input });
    // No access rule: any caller the userType admits.
    if (gate.kind === "noRule") return evaluateGate({ gate: { procedure }, principal });
    if (gate.kind === "open") {
      // Post-filtered, but an authenticated-only procedure admits no guest.
      return (
        principal.isAuthenticated ||
        !userTypeNeedsAuth({ userType: procedure["~orpc"].meta.userType })
      );
    }
    if (holds(gate.accessRule)) return true;
    switch (gate.kind) {
      case "global": {
        return false;
      }
      case "create": {
        return persona.canCreate;
      }
      case "typeScoped":
      case "recordScoped": {
        return teamHasType(gate.objectType) || teamHasType(gate.parentType);
      }
      case "idParam": {
        return holdsObject({ objectType: gate.objectType, id: gate.resourceId });
      }
      default: {
        return false;
      }
    }
  };

  return {
    useAccess: (rule) => allowed(holds(rule)),
    useCanAccessType: ({ accessRule, objectType, parentType }) =>
      allowed(
        holds(accessRule) || teamHasType(objectType) || teamHasType(parentType),
      ),
    useSurfaceAccess: (procedure) => {
      const gate = resolveProcedureGate({ procedure });
      if (gate.kind === "noRule") {
        return allowed(evaluateGate({ gate: { procedure }, principal }));
      }
      return allowed(
        holds(gate.accessRule) ||
          teamHasType(gate.objectType) ||
          teamHasType(gate.parentType),
      );
    },
    useGatePrincipal: () => ({ loading: false, principal }),
    useGateAccess: (gate: Gate) =>
      allowed(evaluateGate({ gate, principal })),
    useResourceAccess: ({ accessRule, objectType, action: _action }) => {
      const hasGlobal = holds(accessRule);
      return {
        loading: false,
        hasGlobal,
        canAccess: (id: string) =>
          hasGlobal || holdsObject({ objectType: objectType as ResourceType, id }),
      };
    },
    useIsAuthenticated: () => ({
      loading: false,
      isAuthenticated: principal.isAuthenticated,
    }),
    useProcedureAccess: (procedure, input) =>
      allowed(procedureAllowed({ procedure, input })),
    useUsableAccess: (procedure) =>
      allowed(
        isUsableGateSatisfied({
          plan: planUsableGate({ procedure }),
          grantedRuleIds: principal.accessRules,
          team: {
            canCreate: persona.canCreate,
            accessibleTypes: [...principal.manageableTypes],
          },
        }),
      ),
  };
}
