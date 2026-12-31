import type { AuthUser, RpcContext } from "@checkstack/backend-api";
import { type ObjectTuple, type TestRule } from "@checkstack/common";
import { testRuleIds } from "@checkstack/common/host";
import type {
  AnySchema,
  ErrorMap,
  InferSchemaInput,
  InferSchemaOutput,
  Meta,
} from "@orpc/contract";
import { call, unlazy, type Lazyable, type Procedure } from "@orpc/server";
import { createFakeAuth, teamRole, type FakeAuth } from "./fake-auth";
import { createMockRpcContext } from "./mock-rpc-context";

// ---------------------------------------------------------------------------
// Principals
// ---------------------------------------------------------------------------

/** A team grant on one object, for a team the principal belongs to. */
export interface TeamGrant {
  objectType: string;
  objectId: string;
  role: "viewer" | "responder" | "editor" | "owner";
}

/**
 * WHO calls a procedure: a user holding global rules, a member of teams that
 * hold grants on objects, a backend service, an application or nobody.
 * Build one with the `*Principal` helpers.
 */
export interface Principal {
  /** The authenticated caller (`undefined` for an anonymous caller). */
  user: AuthUser | undefined;
  /** Rules the anonymous role holds (only read for an anonymous caller). */
  anonymousRules: string[];
  /** Team grants, evaluated by the fake auth service's access engine. */
  grants: Array<TeamGrant & { teamId: string }>;
  /** Object types the caller may CREATE through a type-level team grant. */
  creatorTypes: string[];
}

/**
 * A signed-in user holding the given global rules, named by the rule itself
 * (`rules: [catalogAccess.system.read]`), or `"*"` for all. With no `rules` the
 * user holds none.
 */
export function userPrincipal({
  id = "test-user",
  rules = [],
  teamIds = [],
}: {
  id?: string;
  rules?: readonly TestRule[];
  teamIds?: string[];
} = {}): Principal {
  return {
    user: { type: "user", id, accessRules: testRuleIds({ rules }), teamIds },
    anonymousRules: [],
    grants: [],
    creatorTypes: [],
  };
}

/** A user who holds every rule (what `createMockRpcContext` defaults to). */
export function adminPrincipal({ id = "test-admin" }: { id?: string } = {}) {
  return userPrincipal({ id, rules: ["*"] });
}

/**
 * A team-scoped user: no global rule (unless `rules` says so), but a member of
 * `teamId`, which holds `grants` on specific objects. `creates` lists the types
 * the team may create.
 */
export function teamPrincipal({
  id = "test-team-user",
  teamId = "team-1",
  grants = [],
  creates = [],
  rules = [],
}: {
  id?: string;
  teamId?: string;
  grants?: TeamGrant[];
  creates?: string[];
  rules?: readonly TestRule[];
} = {}): Principal {
  return {
    user: { type: "user", id, accessRules: testRuleIds({ rules }), teamIds: [teamId] },
    anonymousRules: [],
    grants: grants.map((grant) => ({ ...grant, teamId })),
    creatorTypes: creates,
  };
}

/** A trusted backend-to-backend caller (skips access rules, not user types). */
export function servicePrincipal({
  pluginId = "test-service",
}: {
  pluginId?: string;
} = {}): Principal {
  return {
    user: { type: "service", pluginId },
    anonymousRules: [],
    grants: [],
    creatorTypes: [],
  };
}

/** An external application (API key) holding the given global rules. */
export function applicationPrincipal({
  id = "test-app",
  rules = [],
}: {
  id?: string;
  rules?: readonly TestRule[];
} = {}): Principal {
  return {
    user: { type: "application", id, name: id, accessRules: testRuleIds({ rules }) },
    anonymousRules: [],
    grants: [],
    creatorTypes: [],
  };
}

/**
 * An unauthenticated caller. `rules` is what the anonymous role holds: a
 * `public` procedure admits the caller only when it names one of them.
 */
export function anonymousPrincipal({
  rules = [],
}: { rules?: readonly TestRule[] } = {}): Principal {
  return { user: undefined, anonymousRules: testRuleIds({ rules }), grants: [], creatorTypes: [] };
}

function tuplesOf({
  principal,
}: {
  principal: Principal;
}): Map<string, ObjectTuple[]> {
  const byObject = new Map<string, ObjectTuple[]>();
  for (const grant of principal.grants) {
    const key = `${grant.objectType}:${grant.objectId}`;
    const list = byObject.get(key) ?? [];
    list.push(teamRole({ teamId: grant.teamId, role: grant.role }));
    byObject.set(key, list);
  }
  return byObject;
}

/** Build the fake auth service a principal's grants describe. */
export function fakeAuthFor({ principal }: { principal: Principal }): FakeAuth {
  const fake = createFakeAuth({ anonymousRules: principal.anonymousRules });
  const user = principal.user;
  if (user && user.type !== "service") {
    fake.setTeams({ userId: user.id, teamIds: user.teamIds ?? [] });
    for (const objectType of principal.creatorTypes) {
      fake.setCreator({ userId: user.id, objectType });
    }
  }
  for (const [key, tuples] of tuplesOf({ principal })) {
    const [objectType, objectId] = key.split(":");
    fake.setTuples({ objectType: objectType!, objectId: objectId!, tuples });
  }
  return fake;
}

// ---------------------------------------------------------------------------
// callRouter
// ---------------------------------------------------------------------------

type CallableProcedure<
  TInputSchema extends AnySchema,
  TOutputSchema extends AnySchema,
  TErrorMap extends ErrorMap,
  TMeta extends Meta,
> = Procedure<RpcContext, RpcContext, TInputSchema, TOutputSchema, TErrorMap, TMeta>;

/**
 * Build the `RpcContext` a call runs with: the principal as `user`, a fake
 * auth service that answers from the principal's grants, and `context`
 * overrides on top (a real `db`, a spy `emitHook`, ...).
 */
export function createCallContext({
  principal,
  auth,
  context = {},
}: {
  principal: Principal;
  /** One shared world for several calls; defaults to one built from the principal. */
  auth?: RpcContext["auth"];
  context?: Partial<RpcContext>;
}): RpcContext {
  const base = createMockRpcContext({
    user: principal.user,
    auth: auth ?? fakeAuthFor({ principal }).auth,
  });
  return { ...base, ...context };
}

/**
 * Call a procedure of a router as `as`, through the REAL middleware chain the
 * host runs (`implementContract`: correlation, user-type check, access rules,
 * `instanceAccess`, bulk partitioning, read scopes). Resolves to the output;
 * rejects with the `ORPCError` the platform would answer (`FORBIDDEN`,
 * `UNAUTHORIZED`, `NOT_FOUND`, validation errors, ...).
 *
 * @example
 * const output = await callRouter({
 *   procedure: implementContract(stationContract).getStation.handler(({ input }) => loadStation(input.id)),
 *   input: { id: "s1" },
 *   as: teamPrincipal({ grants: [{ objectType: stationAccess.type, objectId: "s1", role: "viewer" }] }),
 * });
 */
export async function callRouter<
  TInputSchema extends AnySchema,
  TOutputSchema extends AnySchema,
  TErrorMap extends ErrorMap,
  TMeta extends Meta,
>({
  procedure,
  input,
  as = adminPrincipal(),
  auth,
  context,
}: {
  /**
   * A procedure of the router, as `router.x` or `t.routerAt<...>().x`. A
   * router typed as `ContractRouter<C>` types its entries as possibly lazy;
   * a lazy procedure is resolved before the call.
   */
  procedure: Lazyable<
    CallableProcedure<TInputSchema, TOutputSchema, TErrorMap, TMeta>
  >;
  input: InferSchemaInput<TInputSchema>;
  /** The caller. Defaults to a user holding every rule. */
  as?: Principal;
  auth?: RpcContext["auth"];
  context?: Partial<RpcContext>;
}): Promise<InferSchemaOutput<TOutputSchema>> {
  const rpcContext = createCallContext({ principal: as, auth, context });
  // `call` types `rest` as an optional options tuple; the context is the one
  // option this harness controls.
  const { default: resolved } = await unlazy(procedure);
  return await call(resolved, input, { context: rpcContext });
}

/**
 * Like {@link callRouter}, but for a call that MUST fail: resolves to the
 * error, and fails the test when the call succeeds.
 *
 * @example
 * const getStation = implementContract(stationContract).getStation.handler(({ input }) => loadStation(input.id));
 * const error = await callRouterError({ procedure: getStation, input: { id }, as: userPrincipal() });
 * expect(error).toMatchObject({ code: "FORBIDDEN" });
 */
export async function callRouterError<
  TInputSchema extends AnySchema,
  TOutputSchema extends AnySchema,
  TErrorMap extends ErrorMap,
  TMeta extends Meta,
>(
  args: Parameters<
    typeof callRouter<TInputSchema, TOutputSchema, TErrorMap, TMeta>
  >[0],
): Promise<Error> {
  try {
    await callRouter(args);
  } catch (error) {
    // An oRPC error (or any thrown Error) is what the caller asked for.
    if (typeof error === "object" && error !== null && "message" in error) {
      return error as Error;
    }
    throw error;
  }
  throw new Error("Expected the call to fail, but it succeeded.");
}
