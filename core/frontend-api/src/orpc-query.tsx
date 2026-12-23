import { createRegisteredContext } from "./registered-context";
import { isDefinitiveError, pluginError } from "@checkstack/common/host";
import { useCallback, useContext, useMemo, type ReactNode } from "react";
import {
  createRouterUtils,
  type RouterUtils,
  type ProcedureUtils,
} from "@orpc/tanstack-query";
import type { NestedClient, ClientContext } from "@orpc/client";
import {
  useQuery,
  useQueries,
  useInfiniteQuery,
  keepPreviousData,
  type InfiniteData,
  type QueryClient,
  useMutation,
  useQueryClient,
  type UseMutationOptions,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { signalScopeMeta } from "@checkstack/signal-common/host";
import { useApi } from "./api-context";
import { backoffMs } from "./backoff";
import {
  rpcApiRef,
  accessApiRef,
  type AccessApi,
  type AccessFailure,
} from "./core-apis";
import { SHELL_QUERY_META, useQueryScopeMeta } from "./query-scope";
import {
  MutationFeedbackContext,
  notifyMutationFailure,
  notifyMutationSuccess,
} from "./mutation-feedback";
import type {
  ClientDefinition,
  InferClient,
  ProcedureWithMeta,
} from "@checkstack/common";
import {
  coverageOf,
  resolveReadState,
  type GatedRead,
  type ReadQuerySnapshot,
  type ReadCoverage,
} from "./gated-read";
import type {
  CachedRead,
  GatedReadOptions,
  MutationProcedureOptions,
  MutationResult,
  PagedData,
} from "./query-types";
import type { ContractProcedure, AnyContractRouter } from "@orpc/contract";

// =============================================================================
// TYPES
// =============================================================================

type OrpcUtils = RouterUtils<NestedClient<ClientContext>>;

// =============================================================================
// CONTEXT
// =============================================================================

const OrpcQueryContext = createRegisteredContext<OrpcUtils | undefined>(
  "frontend-api.OrpcQueryContext",
  undefined);

// =============================================================================
// PROVIDER
// =============================================================================

interface OrpcQueryProviderProps {
  children: ReactNode;
}

/**
 * Provides the typed plugin clients to the application. Mounted by the app
 * shell, inside its API and query providers.
 */
export const OrpcQueryProvider: React.FC<OrpcQueryProviderProps> = ({
  children,
}) => {
  const rpcApi = useApi(rpcApiRef);

  const orpcUtils = useMemo(() => {
    return createRouterUtils(rpcApi.client as NestedClient<ClientContext>);
  }, [rpcApi.client]);

  return (
    <OrpcQueryContext.Provider value={orpcUtils}>
      {children}
    </OrpcQueryContext.Provider>
  );
};

// =============================================================================
// INTERNAL
// =============================================================================

function useOrpcUtils(): OrpcUtils {
  const context = useContext(OrpcQueryContext);
  if (!context) {
    throw new Error(
      "usePluginClient must be used within OrpcQueryProvider. " +
        "Wrap your app with <OrpcQueryProvider>.",
    );
  }
  return context;
}

// =============================================================================
// TYPE HELPERS FOR STRICT operationType INFERENCE
// =============================================================================

/**
 * The authorization verdict a gated hook fuses onto its query/mutation result.
 * Derived from the SAME contract procedure and input the call uses, so it can
 * never drift from what the backend will enforce.
 */
export interface GateVerdict {
  /** Whether the caller is authorized for this exact call. */
  allowed: boolean;
  /** Whether the authorization verdict is still resolving. */
  accessLoading: boolean;
}

/**
 * Whether a gate-fused query should actually fire. A gated query must NEVER
 * issue a call the caller is not authorized for (a guaranteed 403), so it fires
 * ONLY when the caller did not disable it AND the gate resolved to `allowed`.
 * `gateAllowed` is `false` while the verdict is still resolving, so this also
 * holds the fetch until authorization is known. Extracted as a pure function so
 * the guaranteed-403 guard is unit-testable without a DOM/query harness.
 *
 * `callerEnabled` is a boolean ({@link GatedReadOptions} has no function form of
 * `enabled`, which could not be combined with the verdict); unset means `true`.
 */
export function gatedQueryEnabled({
  callerEnabled,
  gateAllowed,
}: {
  callerEnabled: boolean | undefined;
  gateAllowed: boolean;
}): boolean {
  return (callerEnabled ?? true) && gateAllowed;
}

/** The `refetch` of a read that must not run (stable, like TanStack's own). */
const NO_REFETCH = (): Promise<unknown> => Promise.resolve();

/**
 * One of the caller's own access facts. `isLoading` stays true until the server
 * has ANSWERED: a failed request is never read as "no access".
 */
export interface AccessFact<TOutput> {
  data: TOutput | undefined;
  isLoading: boolean;
  /** Set once two tries in a row failed; the app keeps asking by itself. */
  failure?: AccessFailure;
}

/**
 * Query procedure hook interface. There is deliberately NO plain `useQuery`:
 * every read is gate-fused, so a component cannot read a procedure without
 * the caller's verdict, and it cannot reach the data without handling the
 * `denied` / `loading` / `error` states (see {@link GatedRead}).
 * Input is optional when the procedure has no input schema.
 */
export interface QueryProcedure<TInput, TOutput> {
  /**
   * Gate-fused read: derives the authorization gate from this procedure's
   * contract (user type, access rule, instanceAccess mode; per-instance modes
   * read the id from the SAME `input`), keeps the query disabled until the
   * caller is authorized (no guaranteed-403 fetch), and returns a
   * {@link GatedRead}: `data` exists only in the `ready` state.
   */
  useGatedQuery: (
    input?: TInput,
    options?: GatedReadOptions<TOutput>,
  ) => GatedRead<TOutput>;
  /**
   * ONLY for the access machinery itself (the `core.access` implementation
   * reading the caller's own access facts: rules, team grants, create
   * capability). It cannot be gated, because the gate is computed from what it
   * reads. Every other read uses {@link QueryProcedure.useGatedQuery};
   * `scripts/gated-query-usage.test.ts` fails on any other use.
   */
  useAccessFactQuery: (
    input: TInput,
    options: GatedReadOptions<TOutput> & {
      /** Signed-in-only facts pass `isAuthenticated` here (and any own gate). */
      enabled: boolean;
    },
  ) => AccessFact<TOutput>;
  /**
   * The cached answer of this read for the SAME input, to update it before the
   * server confirms a write (see {@link CachedRead}).
   */
  useCachedRead: (input?: TInput) => CachedRead<TOutput>;
  /** The contract procedure, e.g. for a `reads` declaration or a gate. */
  procedure: ProcedureWithMeta;
  /**
   * Imperative one-shot call, outside React Query. Use inside async
   * callbacks that can't host a hook (e.g. a DynamicForm options
   * resolver). Prefer `useGatedQuery` for anything rendered.
   */
  call: (input: TInput) => Promise<TOutput>;
}

/**
 * Mutation procedure hook interface - only exposes useMutation.
 * Mutations don't take input directly - it's passed to mutate/mutateAsync.
 *
 * `TContext` is threaded through the options so optimistic-update sites
 * can return a snapshot from `onMutate` and read it back in `onError`
 * without resorting to `unknown` casts. See
 * `docs/frontend/optimistic-updates.md` for the canonical pattern.
 */
interface MutationProcedure<TInput, TOutput> {
  useMutation: <TContext = unknown>(
    options?: MutationProcedureOptions<TInput, TOutput, TContext>,
  ) => MutationResult<TInput, TOutput, TContext>;
  /**
   * Gate-fused mutation: derives the authorization gate from this procedure's
   * contract and returns the mutation with the `{ allowed, accessLoading }`
   * verdict fused on, so the control that calls `mutate` reads its own
   * enablement from the same object. A mutation's resource id isn't known until
   * `mutate(input)` time, so pass the id-bearing `gateInput` (e.g. `{ id }`,
   * available from the route/row at render) for per-instance (`idParam`) gates;
   * omit it for `create` / `global` gates. You cannot obtain `mutate` without
   * the verdict, so the gate can never be forgotten or drift from the call.
   */
  useGatedMutation: <TContext = unknown>(
    options?: MutationProcedureOptions<TInput, TOutput, TContext> & {
      /** Id-bearing input for per-instance gates; omit for create/global. */
      gateInput?: Partial<TInput>;
    },
  ) => MutationResult<TInput, TOutput, TContext> & GateVerdict;
  /**
   * Imperative one-shot call, outside React Query. Use inside async
   * callbacks that can't host a hook (e.g. a DynamicForm options
   * resolver). Prefer `useMutation` for anything tied to UI lifecycle.
   */
  call: (input: TInput) => Promise<TOutput>;
}

/**
 * Maps a contract procedure to the appropriate hook type based on operationType.
 * Extracts input/output types from ContractProcedure's schema types.
 */
type WrappedProcedure<TContractProcedure, _TClientProcedure> =
  TContractProcedure extends ContractProcedure<
    infer TInputSchema,
    infer TOutputSchema,
    infer _TErrors,
    infer TMeta
  >
    ? TMeta extends { operationType: "mutation" }
      ? MutationProcedure<
          InferSchemaInputType<TInputSchema>,
          InferSchemaOutputType<TOutputSchema>
        >
      : QueryProcedure<
          InferSchemaInputType<TInputSchema>,
          InferSchemaOutputType<TOutputSchema>
        >
    : never;

/**
 * Extract input type from Zod schema.
 * Zod schemas have { _input: T } for input inference.
 * Returns empty object when no input schema is defined (unknown input),
 * allowing useQuery({}) calls for parameterless procedures.
 */
type InferSchemaInputType<T> = T extends { _input: infer I }
  ? unknown extends I
    ? Record<string, never>
    : I
  : Record<string, never>;

/**
 * Extract output type from Zod schema.
 * Zod schemas have { _output: T } for output inference.
 */
type InferSchemaOutputType<T> = T extends { _output: infer O } ? O : unknown;

/**
 * Check if a contract type is a procedure (not a nested router).
 */
type IsContractProcedure<T> =
  T extends ContractProcedure<
    infer _TInput,
    infer _TOutput,
    infer _TErrors,
    infer _TMeta
  >
    ? true
    : false;

/**
 * Maps a contract router to wrapped procedures based on operationType.
 * Recursively handles nested routers.
 */
type WrappedClient<TContract extends AnyContractRouter, TClient> = {
  [K in keyof TClient & keyof TContract]: IsContractProcedure<
    TContract[K]
  > extends true
    ? WrappedProcedure<TContract[K], TClient[K]>
    : TClient[K] extends object
      ? TContract[K] extends AnyContractRouter
        ? WrappedClient<TContract[K], TClient[K]>
        : never
      : never;
};

// =============================================================================
// HOOK: usePluginClient
// =============================================================================

/**
 * Access a plugin's RPC client with TanStack Query integration.
 *
 * Each procedure exposes only the appropriate hook based on its operationType:
 * - `operationType: "query"` → `.useGatedQuery(input, options)` (a
 *   {@link GatedRead}: handle `denied` / `loading` / `error` before `ready`)
 * - `operationType: "mutation"` → `.useMutation(options)`
 *
 * @example
 * ```tsx
 * const catalog = usePluginClient(CatalogApi);
 *
 * // Reads (gate-fused; data only in the ready state)
 * const entities = catalog.getEntities.useGatedQuery({});
 * if (entities.state !== "ready") return <QueryBoundary query={entities} resource="systems">{null}</QueryBoundary>;
 *
 * // Mutations (only useMutation available)
 * const deleteMutation = catalog.deleteSystem.useMutation({
 *   onSuccess: () => toast.success("Deleted!"),
 * });
 *
 * const handleDelete = () => {
 *   deleteMutation.mutate({ id: systemId });
 * };
 * ```
 */
/**
 * Cross-instance cache of wrapped plugin clients, keyed on the STABLE oRPC utils
 * ROOT (the provider's memoized `orpcUtils`, one per rpc client) and then the
 * contract.
 *
 * `wrapPluginUtils` walks a plugin's ENTIRE contract and allocates a
 * hook-wrapper closure per procedure (the AuthApi contract alone is ~80
 * procedures). It must be built ONCE and shared across component instances: a
 * page that gates many rows (e.g. the catalog manager, where every system row
 * mounts several auth-gated badges/actions) would otherwise rebuild the whole
 * wrapper per row - hundreds of throwaway closures per navigation, a real
 * main-thread GC storm.
 *
 * The key MUST be a stable reference shared across those instances. It is NOT
 * `pluginUtils = orpcUtils[pluginId]`: indexing the oRPC `RouterUtils` proxy can
 * return a FRESH object each render, so keying on it misses the cache and
 * rebuilds per row (the regression this guards). `orpcUtils` itself is memoized
 * by `OrpcQueryProvider` on the rpc client, so it is stable and shared by every
 * row; the contract is a module constant. Keying on `(orpcUtils, contract)`
 * therefore builds each plugin's wrapper once for the whole app and lets the
 * cache fall away when the rpc client (and its utils) is re-created.
 */
/** @perCopy A cache: another copy wraps the same client again. */
const wrappedClientCache = new WeakMap<
  object,
  WeakMap<object, Record<string, unknown>>
>();

/**
 * Return the shared wrapped client for `(cacheRoot, contract)`, building it once
 * (from `pluginUtils`) and reusing it for every subsequent caller. `cacheRoot`
 * is the stable key (the memoized `orpcUtils` root in production); `pluginUtils`
 * is only read on a cache miss to build the wrapper. Exported for unit testing;
 * production code reaches it through {@link usePluginClient}.
 */
export function getOrBuildWrappedClient(
  cacheRoot: object,
  pluginUtils: Record<string, unknown>,
  contract: Record<string, unknown>,
  pluginId: string,
): Record<string, unknown> {
  let byContract = wrappedClientCache.get(cacheRoot);
  if (!byContract) {
    byContract = new WeakMap();
    wrappedClientCache.set(cacheRoot, byContract);
  }
  let wrapped = byContract.get(contract);
  if (!wrapped) {
    wrapped = wrapPluginUtils(pluginUtils, contract, pluginId);
    byContract.set(contract, wrapped);
  }
  return wrapped;
}

export function usePluginClient<T extends ClientDefinition>(
  definition: T,
): WrappedClient<NonNullable<T["__contractType"]>, InferClient<T>> {
  const orpcUtils = useOrpcUtils();
  return buildPluginClient({ orpcUtils, definition });
}

/** Resolves a plugin client from a definition, for code that runs outside a render. */
export type PluginClientFactory = <T extends ClientDefinition>(
  definition: T,
) => PluginClient<T>;

/**
 * A stable factory for plugin clients, for async code that cannot call hooks
 * (a display-name batch resolver). Use `client(Def).proc.call(input)`.
 */
export function usePluginClientFactory(): PluginClientFactory {
  const orpcUtils = useContext(OrpcQueryContext);
  return useMemo(
    () =>
      (<T extends ClientDefinition>(definition: T) => {
        // Lazy: a tree without the provider only fails when a resolver
        // actually asks for a client.
        if (!orpcUtils) {
          throw new Error(
            "A client was requested outside OrpcQueryProvider.",
          );
        }
        return buildPluginClient({ orpcUtils, definition });
      }) as PluginClientFactory,
    [orpcUtils],
  );
}

function buildPluginClient<T extends ClientDefinition>({
  orpcUtils,
  definition,
}: {
  orpcUtils: OrpcUtils;
  definition: T;
}): WrappedClient<NonNullable<T["__contractType"]>, InferClient<T>> {
  const pluginUtils = (orpcUtils as Record<string, unknown>)[
    definition.pluginId
  ] as Record<string, unknown> | undefined;

  if (!pluginUtils) {
    throw pluginError({
      code: "CSP716",
      message:
        `Plugin "${definition.pluginId}" not found. ` +
        `Ensure the plugin is installed and the backend is running.`,
    });
  }

  // Get contract for operationType checking
  const contract = definition.contract as Record<string, unknown>;

  // Keyed on the STABLE orpcUtils root (see wrappedClientCache), so the wrapper
  // is built once app-wide and every row gets the SAME cached reference - no
  // useMemo needed for stability, and no per-row rebuild.
  return getOrBuildWrappedClient(
    orpcUtils as object,
    pluginUtils,
    contract,
    definition.pluginId,
  ) as WrappedClient<NonNullable<T["__contractType"]>, InferClient<T>>;
}

// =============================================================================
// WRAPPER IMPLEMENTATION
// =============================================================================

function wrapPluginUtils(
  utils: Record<string, unknown>,
  contract: Record<string, unknown>,
  pluginId: string,
): Record<string, unknown> {
  const wrapped: Record<string, unknown> = {};

  // Iterate over CONTRACT keys (procedure names like "getTheme", "getSystems")
  // not the internal oRPC utility methods ("key", "call", "queryOptions" etc.)
  for (const key of Object.keys(contract)) {
    // Skip oRPC internal metadata keys
    if (key.startsWith("~")) continue;

    const procedureUtils = utils[key] as
      | ProcedureUtils<ClientContext, unknown, unknown, Error>
      | Record<string, unknown>
      | undefined;

    const contractProcedure = contract[key] as
      | Record<string, unknown>
      | undefined;

    if (!procedureUtils || typeof procedureUtils !== "object") {
      // Procedure might not be available in utils
      continue;
    }

    // Check if this is a procedure (has queryOptions or mutationOptions method)
    if (
      typeof (
        procedureUtils as ProcedureUtils<ClientContext, unknown, unknown, Error>
      ).queryOptions === "function" ||
      typeof (
        procedureUtils as ProcedureUtils<ClientContext, unknown, unknown, Error>
      ).mutationOptions === "function"
    ) {
      // Get operationType from contract metadata
      const operationType = getOperationType(contractProcedure, key);
      wrapped[key] = createProcedureHook(
        procedureUtils as ProcedureUtils<
          ClientContext,
          unknown,
          unknown,
          Error
        >,
        operationType,
        pluginId,
        // The contract procedure carries `~orpc.meta` (access + instanceAccess);
        // the gated hooks derive their authorization gate from it. Cast at this
        // internal boundary mirrors `getOperationType`'s `~orpc` access above.
        contractProcedure as unknown as ProcedureWithMeta,
      );
    } else {
      // Nested namespace - recurse
      wrapped[key] = wrapPluginUtils(
        procedureUtils as Record<string, unknown>,
        (contractProcedure || {}) as Record<string, unknown>,
        pluginId,
      );
    }
  }

  return wrapped;
}

/**
 * Extract operationType from contract procedure metadata.
 * Throws if operationType is not defined (required in all contracts).
 */
function getOperationType(
  contractProcedure: Record<string, unknown> | undefined,
  procedureName?: string,
): "query" | "mutation" {
  const orpcMeta = contractProcedure?.["~orpc"] as
    | { meta?: { operationType?: "query" | "mutation" } }
    | undefined;

  const operationType = orpcMeta?.meta?.operationType;

  if (!operationType) {
    throw pluginError({ code: "CSP315", message: `Procedure ${
        procedureName ? `"${procedureName}" ` : ""
      }is missing required "operationType" in contract metadata. ` +
        `Add operationType: "query" or operationType: "mutation" to its proc({ ... }) metadata.` });
  }

  return operationType;
}

/**
 * Build the TanStack mutation options of a wrapped procedure: the oRPC
 * `mutationFn`, the automatic invalidation of the owning plugin's queries, and
 * the declarative `toast` feedback, followed by the caller's own `onSuccess` /
 * `onError` (which run after the wrapper's work).
 */
function useWrappedMutationOptions<TInput, TOutput, TContext>({
  proc,
  pluginId,
  options,
}: {
  proc: ProcedureUtils<ClientContext, TInput, TOutput, Error>;
  pluginId: string;
  options: MutationProcedureOptions<TInput, TOutput, TContext> | undefined;
}): UseMutationOptions<TOutput, Error, TInput, TContext> {
  const queryClient = useQueryClient();
  const feedback = useContext(MutationFeedbackContext);
  const {
    toast,
    onMutate,
    onSuccess,
    onError,
    onSettled,
    invalidatesPluginQueries = true,
  } = options ?? {};
  const base = proc.mutationOptions();
  return {
    mutationKey: base.mutationKey,
    mutationFn: base.mutationFn,
    ...(onMutate && { onMutate: (variables: TInput) => onMutate(variables) }),
    ...(onSettled && {
      onSettled: (
        data: TOutput | undefined,
        error: Error | null,
        variables: TInput,
        context: TContext | undefined,
      ) => onSettled(data, error, variables, context),
    }),
    onSuccess: (data, variables, context) => {
      // Automatically invalidate all queries for this plugin so every view
      // showing its data stays fresh. oRPC query keys are [pathArray, options]
      // where pathArray starts with the pluginId, e.g.
      // ["healthcheck", "getConfigurations"].
      if (invalidatesPluginQueries) {
        void queryClient.invalidateQueries({ queryKey: [[pluginId]] });
      }
      notifyMutationSuccess({ feedback, toast, data, variables });
      return onSuccess?.(data, variables, context);
    },
    onError: (error, variables, context) => {
      notifyMutationFailure({ feedback, toast, error, variables });
      return onError?.(error, variables, context);
    },
  };
}

/**
 * The query options of a read: oRPC's key, with a query function that does
 * NOT take TanStack's abort signal (UX re-check M13). A query whose function
 * reads the signal is CANCELLED when its last observer unmounts and fetched
 * again by the next one, so every remount during a load (the app's remount
 * when the auth plugin replaces the access placeholder, a route change, a
 * StrictMode double mount) sent the same read twice. Without the signal the
 * in-flight read finishes into the cache and the remounted observer reuses
 * it. Exported for its test.
 */
export function readQueryOptions<TInput, TOutput>({
  proc,
  input,
}: {
  /** The oRPC procedure utils: the key comes from oRPC, the call is plain. */
  proc: {
    queryOptions: (options: { input: TInput }) => { queryKey: readonly unknown[] };
    call: (input: TInput) => Promise<TOutput>;
  };
  input: TInput;
}) {
  const { queryKey } = proc.queryOptions({ input });
  return { queryKey, queryFn: () => proc.call(input) };
}

/** The {@link CachedRead} of one query key. */
function cachedReadOf<TOutput>({
  queryClient,
  queryKey,
}: {
  queryClient: QueryClient;
  queryKey: readonly unknown[];
}): CachedRead<TOutput> {
  return {
    patch: async (update) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TOutput>(queryKey);
      if (previous === undefined) return () => {};
      queryClient.setQueryData<TOutput>(queryKey, update(previous));
      return () => {
        queryClient.setQueryData<TOutput>(queryKey, previous);
      };
    },
    invalidate: () => queryClient.invalidateQueries({ queryKey }),
  };
}

/** Creates the hooks of a procedure from its operationType. */
function createProcedureHook<TInput, TOutput>(
  proc: ProcedureUtils<ClientContext, TInput, TOutput, Error>,
  operationType: "query" | "mutation",
  pluginId: string,
  contractProcedure: ProcedureWithMeta,
): QueryProcedure<TInput, TOutput> | MutationProcedure<TInput, TOutput> {
  if (operationType === "mutation") {
    return {
      useMutation: (options) =>
        useMutation(useWrappedMutationOptions({ proc, pluginId, options })),
      useGatedMutation: (options) => {
        // Strip the gate-only field before building the mutation.
        const { gateInput, ...mutationOptions } = options ?? {};
        // Derive the authorization gate from THIS procedure's contract + the
        // id-bearing gateInput. Fused onto the same object as `mutate`, so a
        // control cannot obtain `mutate` without also holding the verdict.
        const accessApi = useApi(accessApiRef);
        const gate = accessApi.useProcedureAccess(contractProcedure, gateInput);
        const mutation = useMutation(
          useWrappedMutationOptions({
            proc,
            pluginId,
            options: mutationOptions,
          }),
        );
        return {
          ...mutation,
          allowed: gate.allowed,
          accessLoading: gate.loading,
        };
      },
      call: (input) => proc.call(input),
    };
  }

  return {
    useGatedQuery: (input, options) =>
      useGatedRead({
        procedure: contractProcedure,
        input,
        options,
        queryOptions: readQueryOptions({ proc, input: input as TInput }),
      }),
    useAccessFactQuery: (input, options) =>
      useAccessFact({
        queryKey: readQueryOptions({ proc, input }).queryKey,
        queryFn: ({ signal }) => proc.call(input, { signal }),
        options,
      }),
    useCachedRead: (input) => {
      const queryClient = useQueryClient();
      const { queryKey } = readQueryOptions({ proc, input: input as TInput });
      return cachedReadOf<TOutput>({ queryClient, queryKey });
    },
    procedure: contractProcedure,
    call: (input) => proc.call(input),
  };
}

/** A request without an answer counts as failed after this long. */
const ACCESS_FACT_TIMEOUT_MS = 30_000;
/** Failed tries before a fact reports its failure: one lost request is no news. */
const REPORTED_AFTER_FAILURES = 2;

/**
 * An access fact is asked for until the server answers, with growing waits.
 * Only a 4xx ends it: that IS an answer. Everything else keeps the verdict
 * `loading`, so nobody loses their rights because a request failed.
 */
function useAccessFact<TOutput>({
  queryKey,
  queryFn,
  options,
}: {
  queryKey: readonly unknown[];
  queryFn: (props: { signal: AbortSignal }) => Promise<TOutput>;
  options: GatedReadOptions<TOutput> & { enabled: boolean };
}): AccessFact<TOutput> {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...cacheOptions(options),
    enabled: options.enabled,
    queryKey,
    queryFn: () => queryFn({ signal: AbortSignal.timeout(ACCESS_FACT_TIMEOUT_MS) }),
    // Access facts decide what is shown; they are not the page's data.
    meta: SHELL_QUERY_META,
    networkMode: "always",
    retry: (_count, error) => !isDefinitiveError({ error }),
    retryDelay: (attempt) => Math.min(30_000, backoffMs({ attempt, baseMs: 1000 })),
  });
  const { data } = query;
  // Not TanStack's `isLoading`: that is false while a retry is held back (a
  // hidden tab), and the caller would look like somebody without any right.
  const isLoading = options.enabled && query.isPending;
  if (!isLoading || query.failureCount < REPORTED_AFTER_FAILURES || !query.failureReason) {
    return { data, isLoading };
  }
  return {
    data,
    isLoading,
    failure: {
      error: query.failureReason,
      // A fetch that waits for its next try has to end before a new one starts.
      retry: () => {
        void queryClient
          .cancelQueries({ queryKey, exact: true })
          .then(() => query.refetch());
      },
    },
  };
}

/**
 * Whether a procedure's result is filtered per caller (so an empty ready
 * result means "nothing you can see"): a team-scoped list / record read.
 */
function isFilteredRead(procedure: ProcedureWithMeta): boolean {
  const meta = procedure["~orpc"].meta;
  if ((meta.access ?? []).length === 0) return false;
  const by = meta.instanceAccess?.by;
  return by === "listFilter" || by === "record" || by === "parentRecord";
}

/**
 * The scope of a read's ready result. A declared filtered mode is complete
 * ("all") only through the global rule; a RULE-LESS read whose access the
 * HANDLER enforces (`accessNote`, e.g. `problems.listProblems` filters per
 * kind) has no rule to prove it complete, so an empty result always means
 * "nothing you can see". A ruled read with an `accessNote` addendum follows
 * its declared mode.
 */
function readScopeOfProcedure({
  procedure,
  viaGlobalRule,
}: {
  procedure: ProcedureWithMeta;
  viaGlobalRule: boolean | undefined;
}): ReadCoverage {
  const meta = procedure["~orpc"].meta;
  if (meta.accessNote !== undefined && (meta.access ?? []).length === 0) {
    return "visible";
  }
  return coverageOf({
    filtered: isFilteredRead(procedure),
    viaGlobalRule: viaGlobalRule ?? true,
  });
}

/**
 * What a gated hook returns for one query: the state, and the controls that
 * respect the gate. When the caller's access itself cannot be loaded, the read
 * reports that failure instead of loading for ever.
 */
function gatedReadOf<TOutput>({
  procedure,
  gate,
  callerEnabled,
  fire,
  query,
}: {
  procedure: ProcedureWithMeta;
  gate: ReturnType<AccessApi["useProcedureAccess"]>;
  callerEnabled: boolean | undefined;
  /** The query may be sent (the gate allows it and the caller enabled it). */
  fire: boolean;
  query: ReadQuerySnapshot<TOutput> & {
    refetch: () => Promise<unknown>;
    isFetching: boolean;
  };
}): GatedRead<TOutput> {
  const controls = {
    // TanStack's `refetch` ignores `enabled`: without this a retry button on a
    // refused or disabled read would send the request the gate held back.
    refetch: fire ? query.refetch : NO_REFETCH,
    isFetching: query.isFetching,
    allowed: gate.allowed,
    accessLoading: gate.loading,
  };
  const state = resolveReadState({
    callerEnabled: callerEnabled ?? true,
    allowed: gate.allowed,
    accessLoading: gate.loading,
    scope: readScopeOfProcedure({ procedure, viaGlobalRule: gate.viaGlobalRule }),
    query,
  });
  const { failure } = gate;
  if (state.state === "loading" && !gate.allowed && failure) {
    return {
      ...controls,
      state: "error",
      error: failure.error,
      refetch: async () => failure.retry(),
    };
  }
  return { ...controls, ...state };
}

/**
 * The gate-fused read behind `useGatedQuery` (and `useGatedCustomQuery`):
 * the verdict comes from the contract procedure and the SAME input, the
 * query never fires for a denied caller, and the result is a
 * {@link GatedRead}.
 */
function useGatedRead<TOutput>({
  procedure,
  input,
  options,
  queryOptions,
}: {
  procedure: ProcedureWithMeta;
  input: unknown;
  options: GatedReadOptions<TOutput> | undefined;
  queryOptions: { queryKey: readonly unknown[]; queryFn: () => Promise<TOutput> };
}): GatedRead<TOutput> {
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(procedure, input);
  // Never fire a call the caller isn't authorized for (a guaranteed 403).
  // `allowed` is false while the verdict resolves, so this also waits.
  const fire = gatedQueryEnabled({
    callerEnabled: options?.enabled,
    gateAllowed: gate.allowed,
  });
  const scope = useQueryScopeMeta();
  const { meta, ...cache } = cacheOptions(options ?? {});
  const query = useQuery({
    ...queryOptions,
    ...cache,
    enabled: fire,
    // Two readers of `meta`: who the read belongs to, and which signals refresh it.
    meta: { ...meta, ...scope },
  });
  return gatedReadOf({
    procedure,
    gate,
    callerEnabled: options?.enabled,
    fire,
    query,
  });
}

/**
 * The query library's options for ours. Only what the caller set is passed on:
 * an explicit `undefined` would replace the app's default.
 */
function cacheOptions<TOutput>({
  staleTime,
  gcTime,
  refetchInterval,
  refetchIntervalInBackground,
  keepPrevious,
  retry,
  signalScope,
}: GatedReadOptions<TOutput>): Pick<
  UseQueryOptions<TOutput, Error>,
  | "staleTime"
  | "gcTime"
  | "refetchInterval"
  | "refetchIntervalInBackground"
  | "placeholderData"
  | "retry"
  | "meta"
> {
  return {
    ...(staleTime !== undefined && { staleTime }),
    ...(gcTime !== undefined && { gcTime }),
    ...(refetchInterval !== undefined && {
      refetchInterval:
        typeof refetchInterval === "function"
          ? (query) => refetchInterval(query.state.data)
          : refetchInterval,
    }),
    ...(refetchIntervalInBackground !== undefined && { refetchIntervalInBackground }),
    ...(keepPrevious && { placeholderData: keepPreviousData }),
    ...(retry !== undefined && { retry }),
    ...(signalScope !== undefined && { meta: signalScopeMeta }),
  };
}

/**
 * Several gate-fused reads of ONE procedure (a fan-out over a dynamic list,
 * e.g. one history read per targeted check). The gate is the procedure's own,
 * checked once with `gateInput`; no query fires for a denied caller. Each
 * result is a {@link GatedRead}, in the order of `queries`.
 */
export function useGatedQueries<TOutput>({
  reads,
  gateInput,
  queries,
  enabled,
  refetchInterval,
  staleTime,
  keepPrevious,
}: {
  /** The contract procedure every query function calls. */
  reads: ProcedureWithMeta;
  gateInput?: unknown;
  queries: readonly {
    queryKey: readonly unknown[];
    queryFn: () => Promise<TOutput>;
  }[];
  enabled?: boolean;
  refetchInterval?: number | false;
  staleTime?: number;
  /**
   * Keep showing the previous key's data while a new key loads; the read stays `ready` with `isPlaceholderData`.
   * An error or a denial is never hidden behind it.
   */
  keepPrevious?: boolean;
}): GatedRead<TOutput>[] {
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(reads, gateInput);
  const fire = gatedQueryEnabled({ callerEnabled: enabled, gateAllowed: gate.allowed });
  const results = useQueries({
    queries: queries.map((query) => ({
      queryKey: query.queryKey,
      queryFn: query.queryFn,
      enabled: fire,
      ...cacheOptions({ refetchInterval, staleTime, keepPrevious }),
    })),
  });
  return results.map((query) =>
    gatedReadOf({ procedure: reads, gate, callerEnabled: enabled, fire, query }),
  );
}

/** Paging controls of a {@link useGatedInfiniteQuery} read. */
export interface InfiniteReadControls {
  fetchNextPage: () => Promise<unknown>;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
}

/**
 * A gate-fused, cursor-paged read ("load more"): the gate is the procedure the
 * page function calls, checked with `gateInput`. The result is a
 * {@link GatedRead} of the {@link PagedData}, plus the paging controls.
 */
export function useGatedInfiniteQuery<TPage, TPageParam>({
  reads,
  gateInput,
  queryKey,
  queryFn,
  initialPageParam,
  getNextPageParam,
  enabled,
}: {
  reads: ProcedureWithMeta;
  gateInput?: unknown;
  queryKey: readonly unknown[];
  queryFn: (props: { pageParam: TPageParam }) => Promise<TPage>;
  initialPageParam: TPageParam;
  getNextPageParam: (lastPage: TPage) => TPageParam | undefined;
  enabled?: boolean;
}): GatedRead<PagedData<TPage, TPageParam>> & InfiniteReadControls {
  const accessApi = useApi(accessApiRef);
  const gate = accessApi.useProcedureAccess(reads, gateInput);
  const fire = gatedQueryEnabled({ callerEnabled: enabled, gateAllowed: gate.allowed });
  const query = useInfiniteQuery<
    TPage,
    Error,
    InfiniteData<TPage, TPageParam>,
    readonly unknown[],
    TPageParam
  >({
    queryKey,
    // TanStack types `pageParam` as `unknown` in the function context; it is
    // always `initialPageParam` or a `getNextPageParam` result (TPageParam).
    queryFn: ({ pageParam }) => queryFn({ pageParam: pageParam as TPageParam }),
    initialPageParam,
    getNextPageParam,
    enabled: fire,
  });
  return {
    ...gatedReadOf({ procedure: reads, gate, callerEnabled: enabled, fire, query }),
    fetchNextPage: fire ? query.fetchNextPage : NO_REFETCH,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
  };
}

/**
 * A gate-fused read whose data is not ONE procedure call (every page of a
 * list, a merge of pages): the gate is the procedure the query function
 * calls, checked with `gateInput`. Use the plugin client's `useGatedQuery`
 * for a single call.
 */
export function useGatedCustomQuery<TOutput>({
  reads,
  gateInput,
  queryKey,
  queryFn,
  enabled,
  refetchInterval,
  staleTime,
  keepPrevious,
}: {
  /** The contract procedure the query function calls. */
  reads: ProcedureWithMeta;
  /** The input the gate reads per-instance ids from (often the filters). */
  gateInput?: unknown;
  queryKey: readonly unknown[];
  queryFn: () => Promise<TOutput>;
  enabled?: boolean;
  refetchInterval?: number | false;
  staleTime?: number;
  /** See {@link useGatedQueries}. */
  keepPrevious?: boolean;
}): GatedRead<TOutput> {
  return useGatedRead({
    procedure: reads,
    input: gateInput,
    options: { enabled, refetchInterval, staleTime, keepPrevious },
    queryOptions: { queryKey, queryFn },
  });
}

/**
 * Refresh every read of ANOTHER plugin after a write that changes its data
 * (linking a problem to an incident changes the problem list). A write already
 * refreshes the reads of its own plugin.
 *
 * @example
 * const refreshPlugin = usePluginQueryInvalidation();
 * const incident = usePluginClient(IncidentApi);
 * const link = incident.linkProblems.useMutation({ onSuccess: () => refreshPlugin(ProblemsApi) });
 */
export function usePluginQueryInvalidation(): (
  definition: Pick<ClientDefinition, "pluginId">,
) => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    ({ pluginId }) => queryClient.invalidateQueries({ queryKey: [[pluginId]] }),
    [queryClient],
  );
}

// =============================================================================
// TYPED PROCEDURE SELECTION
// =============================================================================

/** The wrapped (hook-bearing) client type of a plugin's client definition. */
export type PluginClient<T extends ClientDefinition> = WrappedClient<
  NonNullable<T["__contractType"]>,
  InferClient<T>
>;

/** Names of the query procedures (those with `useQuery`) of a plugin client. */
export type QueryProcedureName<T extends ClientDefinition> = {
  [K in keyof PluginClient<T>]: PluginClient<T>[K] extends {
    useGatedQuery: unknown;
  }
    ? K
    : never;
}[keyof PluginClient<T>] &
  string;

/** Input type of the query procedure `K` of plugin client `T`. */
export type QueryProcedureInput<
  T extends ClientDefinition,
  K extends QueryProcedureName<T>,
> = PluginClient<T>[K] extends QueryProcedure<infer I, infer _O> ? I : never;

/** Output type of the query procedure `K` of plugin client `T`. */
export type QueryProcedureOutput<
  T extends ClientDefinition,
  K extends QueryProcedureName<T>,
> = PluginClient<T>[K] extends QueryProcedure<infer _I, infer O> ? O : never;

/**
 * Result of a gate-fused query, as `useGatedQuery` returns it.
 *
 * @public Names what `useGatedQuery` returns, for a hook or prop that passes it on.
 */
export type GatedQueryResult<TOutput> = GatedRead<TOutput>;
