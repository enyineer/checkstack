import {
  decideProcedureAccess,
  evaluateGate,
  isAccessRuleSatisfied,
  isUsableGateSatisfied,
  planProcedureAccess,
  planUsableGate,
  teamGrantTypes,
  type AccessRule,
  type Gate,
  type GatePrincipal,
  type ProcedureWithMeta,
} from "@checkstack/common";
import { staticRead, type GatedRead } from "@checkstack/frontend-api";

/**
 * A rule-driven fake of the frontend access API and plugin clients, for tests
 * that prove a control is hidden without its access rule and shown with it.
 *
 * Every gate verdict is derived from the REAL contract metadata (`access` of the
 * procedure a control calls), so a test fails when a control is gated on the
 * wrong rule, not only when the component forgets to gate.
 *
 * ```ts
 * const realFrontendApi = await import("@checkstack/frontend-api");
 * const harness = createGateHarness();
 * mock.module("@checkstack/frontend-api", () => ({
 *   ...realFrontendApi,
 *   useApi: harness.useApi,
 *   usePluginClient: harness.usePluginClient,
 * }));
 * harness.hold(["gitops.provider.operate"]);
 * ```
 */

/** The slice of an oRPC contract procedure the harness reads. */
export interface ProcedureLike {
  "~orpc": { meta: { access?: readonly AccessRule[] } };
}

/** The slice of a client definition (`XApi`) the harness reads. */
export interface ClientDefinitionLike {
  pluginId: string;
  contract: Record<string, unknown>;
}

/** One recorded `mutate` / `mutateAsync` call. */
export interface RecordedCall {
  pluginId: string;
  procedure: string;
  input: unknown;
}

export interface GateHarness {
  /** Replace the set of rule ids the fake caller holds (`"*"` allowed). */
  hold: (rules: readonly string[]) => void;
  /**
   * Simulate a team-scoped caller: the resource types a team grants any role on
   * (`myTeamGrantTypes`) and whether a team creator grant allows creating
   * (`canCreate`). Used by the usable / procedure verdicts, exactly like the
   * real access API, so a test can prove a team manager (no global rule) sees a
   * control.
   */
  holdTeam: (team: { types?: readonly string[]; canCreate?: boolean }) => void;
  /**
   * Answers served by `useGatedQuery` (a READY read; a procedure with no answer
   * stays `loading`, a procedure the caller may not call is `denied`) and
   * `useAccessFactQuery`, keyed `"<pluginId>.<procedure>"`. An `Error` value
   * is served as a FAILED read.
   */
  setQueryData: (data: Record<string, unknown>) => void;
  /**
   * Procedures whose `mutateAsync` rejects with this error, keyed
   * `"<pluginId>.<procedure>"`. The call is still recorded.
   */
  setMutationErrors: (errors: Record<string, Error>) => void;
  /** Register a value `useApi` returns for an api ref id (e.g. `core.auth`). */
  setApi: (refId: string, value: unknown) => void;
  /** Mutations the component fired, in order. */
  calls: RecordedCall[];
  /** Forget held rules, query data, apis and recorded calls (call in `beforeEach`). */
  reset: () => void;
  useApi: (ref: { id: string }) => unknown;
  usePluginClient: (definition: ClientDefinitionLike) => unknown;
}

const fact = <T,>(value: T) => ({ loading: false, value });

/** An `Error` served by `setQueryData` stands for a failed read. */
const isErrorValue = (value: unknown): value is Error =>
  Object.prototype.toString.call(value) === "[object Error]";

export function createGateHarness(): GateHarness {
  let held: readonly string[] = [];
  let teamTypes: readonly string[] = [];
  let teamCanCreate = false;
  let queryData: Record<string, unknown> = {};
  let mutationErrors: Record<string, Error> = {};
  const apis = new Map<string, unknown>();
  const calls: RecordedCall[] = [];

  // `holdTeam({ types })` stands for an Editor role on objects of the types.
  const teamGrants = () =>
    teamGrantTypes({ manage: teamTypes, create: teamCanCreate ? teamTypes : [] });

  const ruleAllowed = (rule: AccessRule): boolean =>
    isAccessRuleSatisfied([...held], rule);
  const grantedIds = (
    ask: { objectType: string; resourceIds: string[] } | undefined,
  ): readonly string[] =>
    ask !== undefined && teamTypes.includes(ask.objectType) ? ask.resourceIds : [];
  // The procedure verdict runs the SAME evaluator as the real access API
  // (`planProcedureAccess` / `decideProcedureAccess`), with the team facts
  // read off `holdTeam`.
  const procedureAllowed = (
    procedure: ProcedureLike | undefined,
    input?: unknown,
  ): boolean => {
    if (procedure === undefined) return true;
    const plan = planProcedureAccess({
      procedure: procedure as ProcedureWithMeta,
      input,
      accessRules: held,
      rulesLoading: false,
      isAuthenticated: true,
    });
    return decideProcedureAccess({
      plan,
      facts: {
        rulesLoading: false,
        isAuthenticated: true,
        canCreate: fact(teamCanCreate),
        teamGrants: fact(teamGrants()),
        // A team grant on a type (`holdTeam({ types })`) stands for a grant on
        // every instance of it, so each asked-for id of that type is granted.
        accessibleIds: fact(grantedIds(plan.fetch.accessibleIds)),
        parentAccessibleIds: fact(grantedIds(plan.fetch.parentAccessibleIds)),
      },
    }).allowed;
  };

  // Surface / usable verdicts: the usable plan the real access API runs.
  const usableAllowed = (procedure: ProcedureLike | undefined): boolean => {
    const rule = procedure?.["~orpc"]?.meta?.access?.[0];
    if (rule === undefined) return true;
    if (ruleAllowed(rule)) return true;
    // `planUsableGate` never throws: a non-procedure is planned as unusable.
    return isUsableGateSatisfied({
      plan: planUsableGate({ procedure: procedure as ProcedureWithMeta }),
      grantedRuleIds: held,
      team: { canCreate: teamCanCreate, accessibleTypes: teamTypes },
    });
  };

  // The caller facts route gates are evaluated against (sidebar, guard, tour).
  const principal = (): GatePrincipal => ({
    isAuthenticated: true,
    accessRules: held,
    isInAnyTeam: teamTypes.length > 0 || teamCanCreate,
    managesAnyTeam: false,
    teamGrants: teamGrants(),
  });

  const accessApi = {
    useGatePrincipal: () => ({ loading: false, principal: principal() }),
    useGateAccess: (gate: Gate) => ({
      loading: false,
      allowed: evaluateGate({ gate, principal: principal() }),
    }),
    useAccess: (rule: AccessRule) => ({
      loading: false,
      allowed: ruleAllowed(rule),
    }),
    useCanAccessType: ({ accessRule }: { accessRule: AccessRule }) => ({
      loading: false,
      allowed: ruleAllowed(accessRule),
    }),
    useSurfaceAccess: (procedure: ProcedureLike) => ({
      loading: false,
      allowed: usableAllowed(procedure),
    }),
    useUsableAccess: (procedure: ProcedureLike) => ({
      loading: false,
      allowed: usableAllowed(procedure),
    }),
    useRouteAccess: ({ accessRule }: { accessRule?: AccessRule }) => ({
      loading: false,
      allowed: accessRule === undefined ? true : ruleAllowed(accessRule),
    }),
    useResourceAccess: ({ accessRule }: { accessRule: AccessRule }) => {
      const hasGlobal = ruleAllowed(accessRule);
      return { loading: false, hasGlobal, canAccess: () => hasGlobal };
    },
    useIsAuthenticated: () => ({ loading: false, isAuthenticated: true }),
    useProcedureAccess: (procedure: ProcedureLike, input?: unknown) => ({
      loading: false,
      allowed: procedureAllowed(procedure, input),
    }),
  };

  const queryResult = (key: string) => ({
    data: queryData[key],
    isLoading: false,
    isPending: false,
    isFetching: false,
    isError: false,
    error: null,
    refetch: async () => ({}),
  });

  const gatedRead = (key: string, allowed: boolean): GatedRead<unknown> => {
    if (!allowed) return staticRead({ state: "denied" });
    if (!(key in queryData)) return staticRead({ state: "loading" });
    const value = queryData[key];
    return isErrorValue(value)
      ? staticRead({ state: "error", error: value })
      : staticRead({ state: "ready", data: value });
  };

  const createClient = ({
    pluginId,
    contract,
  }: ClientDefinitionLike): Record<string, unknown> => {
    const client: Record<string, unknown> = {};
    for (const procedure of Object.keys(contract)) {
      const proc = contract[procedure] as ProcedureLike;
      const key = `${pluginId}.${procedure}`;
      const mutation = () => ({
        isPending: false,
        isSuccess: false,
        isError: false,
        error: null,
        data: undefined,
        reset: () => {},
        mutate: (input: unknown) => {
          calls.push({ pluginId, procedure, input });
        },
        mutateAsync: async (input: unknown) => {
          calls.push({ pluginId, procedure, input });
          const error = mutationErrors[key];
          if (error) throw error;
          return {};
        },
      });
      client[procedure] = {
        procedure: proc,
        useAccessFactQuery: () => queryResult(key),
        useGatedQuery: () => gatedRead(key, procedureAllowed(proc)),
        useMutation: mutation,
        useGatedMutation: () => ({
          ...mutation(),
          allowed: procedureAllowed(proc),
          accessLoading: false,
        }),
        call: async () => queryData[key] ?? {},
      };
    }
    return client;
  };

  const clients = new Map<string, Record<string, unknown>>();

  return {
    hold: (rules) => {
      held = rules;
    },
    holdTeam: (team) => {
      teamTypes = team.types ?? [];
      teamCanCreate = team.canCreate ?? false;
    },
    setQueryData: (data) => {
      queryData = data;
    },
    setMutationErrors: (errors) => {
      mutationErrors = errors;
    },
    setApi: (refId, value) => {
      apis.set(refId, value);
    },
    calls,
    reset: () => {
      mutationErrors = {};
      held = [];
      teamTypes = [];
      teamCanCreate = false;
      queryData = {};
      apis.clear();
      calls.length = 0;
    },
    useApi: (ref) => (ref.id === "core.access" ? accessApi : apis.get(ref.id)),
    usePluginClient: (definition) => {
      let client = clients.get(definition.pluginId);
      if (!client) {
        client = createClient(definition);
        clients.set(definition.pluginId, client);
      }
      return client;
    },
  };
}
