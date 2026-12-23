import {
  evaluateGate,
  isAccessRuleSatisfied,
  isUsableGateSatisfied,
  planUsableGate,
  decideProcedureAccess,
  planProcedureAccess,
  canAccessType,
  teamGrantTypes,
  teamRoleSatisfies,
  NO_TEAM_GRANTS,
  type AccessRule,
  type Gate,
  type GatePrincipal,
  type ProcedureWithMeta,
  type ResourceType,
  type TeamAccessAction,
  type TeamGrantTypes,
  type TeamRole,
  type TestRule,
} from "@checkstack/common";
import { testRuleIds } from "@checkstack/common/host";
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

const NO_RULES: readonly TestRule[] = [];

const allowed = (value: boolean) => ({ loading: false, allowed: value });
const fact = <T>(value: T) => ({ loading: false, value });

function principalOf({
  signedIn,
  rules,
  inTeam,
  managesTeam,
  teamGrants = NO_TEAM_GRANTS,
}: {
  signedIn: boolean;
  rules: readonly TestRule[];
  inTeam: boolean;
  managesTeam: boolean;
  teamGrants?: TeamGrantTypes;
}): GatePrincipal {
  return {
    isAuthenticated: signedIn,
    accessRules: testRuleIds({ rules }),
    isInAnyTeam: inTeam,
    managesAnyTeam: managesTeam,
    teamGrants,
  };
}

function typesSatisfying({
  roles,
  action,
}: {
  roles: Readonly<Record<string, TeamRole>>;
  action: TeamAccessAction;
}): string[] {
  return Object.entries(roles)
    .filter(([, role]) => teamRoleSatisfies({ role, action }))
    .map(([type]) => type);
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
    }),
    accessibleIds: {},
    canCreate: true,
  };
}

/**
 * A signed-in user holding the given global rules, named by the rule itself:
 * `userPersona({ rules: [catalogAccess.system.read] })`. With none, a signed-in
 * user who may read nothing.
 */
export function userPersona({
  rules = NO_RULES,
  name = "user",
}: { rules?: readonly TestRule[]; name?: string } = {}): Persona {
  return {
    name,
    principal: principalOf({
      signedIn: true,
      rules,
      inTeam: false,
      managesTeam: false,
    }),
    accessibleIds: {},
    canCreate: false,
  };
}

/**
 * A team-scoped user: no global rule (unless `rules` says so), a member of a
 * team that holds grants. `manageableTypes` are the qualified types the team
 * may create or manage, `roles` the weaker roles it holds on SOME object of a
 * type (`{ "catalog.system": "viewer" }`), `accessibleIds` the objects it holds
 * a role on (at least Viewer, or the role `roles` names for the type).
 */
export function teamPersona({
  rules = NO_RULES,
  manageableTypes = [],
  roles = {},
  accessibleIds = {},
  canCreate = false,
  manager = false,
  name = "team member",
}: {
  rules?: readonly TestRule[];
  manageableTypes?: readonly string[];
  roles?: Readonly<Record<string, TeamRole>>;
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
      teamGrants: teamGrantTypes({
        read: [
          ...typesSatisfying({ roles, action: "read" }),
          ...Object.entries(accessibleIds)
            .filter(([, ids]) => ids.length > 0)
            .map(([type]) => type),
        ],
        operate: typesSatisfying({ roles, action: "operate" }),
        manage: [
          ...manageableTypes,
          ...typesSatisfying({ roles, action: "manage" }),
        ],
        create: manageableTypes,
      }),
    }),
    accessibleIds,
    canCreate,
  };
}

/** Nobody signed in. Public pages and `{ public }` gates still admit them. */
export function guestPersona({
  rules = NO_RULES,
}: { rules?: readonly TestRule[] } = {}): Persona {
  return {
    name: "guest",
    principal: principalOf({
      signedIn: false,
      rules,
      inTeam: false,
      managesTeam: false,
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
 *
 * @public A test that renders outside `renderPlugin` gives a component the access of a
 * persona.
 */
export function createPersonaAccessApi({
  persona,
}: {
  persona: Persona;
}): AccessApi {
  const { principal } = persona;
  const holds = (rule: AccessRule): boolean =>
    isAccessRuleSatisfied(principal.accessRules, rule);
  const holdsObject = ({
    objectType,
    id,
  }: {
    objectType: string;
    id: string | undefined;
  }): boolean =>
    id !== undefined && (persona.accessibleIds[objectType] ?? []).includes(id);

  /**
   * The SAME evaluator the real access API runs (`planProcedureAccess` /
   * `decideProcedureAccess`), with the team facts read off the persona
   * instead of the server, so a persona can never be admitted (or refused)
   * where the real app would not.
   */
  const procedureVerdict = ({
    procedure,
    input,
  }: {
    procedure: ProcedureWithMeta;
    input?: unknown;
  }) => {
    const plan = planProcedureAccess({
      procedure,
      input,
      accessRules: principal.accessRules,
      rulesLoading: false,
      isAuthenticated: principal.isAuthenticated,
    });
    const idsOf = (fetch: { objectType: string; resourceIds: string[] } | undefined) =>
      fetch
        ? fact(
            fetch.resourceIds.filter((id) =>
              holdsObject({ objectType: fetch.objectType, id }),
            ),
          )
        : undefined;
    return decideProcedureAccess({
      plan,
      facts: {
        rulesLoading: false,
        isAuthenticated: principal.isAuthenticated,
        canCreate: fact(persona.canCreate),
        teamGrants: fact(principal.teamGrants),
        accessibleIds: idsOf(plan.fetch.accessibleIds),
        parentAccessibleIds: idsOf(plan.fetch.parentAccessibleIds),
      },
    });
  };

  return {
    useAccess: (rule) => allowed(holds(rule)),
    useCanAccessType: ({ accessRule, objectType, parentType }) =>
      allowed(canAccessType({ accessRule, objectType, parentType, principal })),
    useSurfaceAccess: (procedure) =>
      allowed(evaluateGate({ gate: { procedure }, principal })),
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
      procedureVerdict({ procedure, input }),
    useUsableAccess: (procedure) => {
      const plan = planUsableGate({ procedure });
      const { team } = plan;
      return allowed(
        isUsableGateSatisfied({
          plan,
          grantedRuleIds: principal.accessRules,
          team: {
            canCreate: persona.canCreate,
            accessibleTypes:
              team.kind === "types"
                ? [
                    ...principal.teamGrants[team.action],
                    ...(team.objectGrantsOnly ? [] : principal.teamGrants.create),
                  ]
                : [],
          },
        }),
      );
    },
  };
}
