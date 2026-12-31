/**
 * The result of every read in a frontend: a discriminated state the type system
 * forces a component to handle.
 *
 * A monitoring product must never turn "I could not read it" into "there is
 * nothing": an empty list rendered for a 403, a network error or a 500 is a
 * false all-clear ("No open problems"). So a read never hands out `data`
 * outside the `ready` state. Reading `read.data` before narrowing on
 * `read.state === "ready"` does not compile, and an empty state can only be
 * computed from ready data. The `denied` state is the caller who may not call
 * the procedure at all (no global rule, no team grant, or a guest on a
 * signed-in-only read): the component renders nothing for it.
 *
 * - `denied`  the caller may not call the procedure (the call never fires).
 * - `loading` the access verdict or the first load is still pending.
 * - `idle`    the caller disabled the read (`enabled: false`) and has no data.
 * - `error`   the read failed (network, 5xx, an unexpected 4xx).
 * - `ready`   the data, with the `scope` of what it covers.
 */

/**
 * What a ready result covers. `all`: the caller holds the procedure's rule
 * globally (or the procedure is not team-scoped), so an empty result means
 * there is nothing. `visible`: the server filtered the result to what the
 * caller's team grants cover, so an empty result means "nothing you can see",
 * never a global all-clear. Word empty states accordingly
 * ({@link emptyStateTitle}).
 */
export type ReadCoverage = "all" | "visible";

/** Controls every read result carries, whatever its state. */
export interface ReadControls {
  /** Re-run the read (a no-op while the caller is denied or disabled). */
  refetch: () => Promise<unknown>;
  /** A request is in flight (initial load or background refetch). */
  isFetching: boolean;
  /** The caller may call the procedure with this input. */
  allowed: boolean;
  /** The access verdict is still resolving. */
  accessLoading: boolean;
}

/** The state part of a {@link GatedRead}, discriminated on `state`. */
export type ReadState<TData> =
  | { state: "denied" }
  | { state: "loading" }
  | { state: "idle" }
  | { state: "error"; error: Error }
  | {
      state: "ready";
      data: TData;
      scope: ReadCoverage;
      /** The data is a placeholder (e.g. the previous page) while loading. */
      isPlaceholderData: boolean;
      /** When the data was last fetched (epoch ms). */
      dataUpdatedAt: number;
      /**
       * Asking again failed, so the data may be out of date. Only a read with
       * `keepOnError` has it; any other is `error` then. Show it to the user
       * (`RefreshFailedNotice`).
       */
      refreshError?: Error;
    };

/** A read: its {@link ReadState} plus the {@link ReadControls}. */
export type GatedRead<TData> = ReadControls & ReadState<TData>;

/** The slice of a query result {@link resolveReadState} reads. */
export interface ReadQuerySnapshot<TData> {
  data: TData | undefined;
  error: Error | null;
  isError: boolean;
  isPlaceholderData: boolean;
  dataUpdatedAt: number;
}

/**
 * PURE: the state of a read from its access verdict and query snapshot.
 * Precedence: a read the caller disabled and never loaded is `idle`; then the
 * access verdict (`loading`, `denied`); then a failure (`error` wins over stale
 * data: a failed refresh is not a current answer, unless the caller asked to
 * keep it for a form); then `ready`.
 */
export function resolveReadState<TData>({
  callerEnabled,
  allowed,
  accessLoading,
  scope,
  keepOnError = false,
  query,
}: {
  /** The caller's own `enabled` option resolved to a boolean. */
  callerEnabled: boolean;
  allowed: boolean;
  accessLoading: boolean;
  scope: ReadCoverage;
  /** See `GatedReadOptions.keepOnError`. */
  keepOnError?: boolean;
  query: ReadQuerySnapshot<TData>;
}): ReadState<TData> {
  if (!callerEnabled && query.data === undefined && !query.isError) {
    return { state: "idle" };
  }
  if (!allowed) {
    return accessLoading ? { state: "loading" } : { state: "denied" };
  }
  const kept = keepOnError && query.data !== undefined && !isRefusal(query.error);
  const failure = query.error ?? new Error("The read failed");
  if (query.isError && !kept) return { state: "error", error: failure };
  if (query.data === undefined) return { state: "loading" };
  return {
    state: "ready",
    data: query.data,
    scope,
    isPlaceholderData: query.isPlaceholderData,
    dataUpdatedAt: query.dataUpdatedAt,
    ...(query.isError ? { refreshError: failure } : {}),
  };
}

/**
 * The scope of a ready read: `visible` when the server filters the result to
 * the caller's team grants (a `listFilter` / `record` / `parentRecord` read)
 * and the caller does not hold the rule globally, else `all`.
 *
 * @public A component with its own query says whether the answer covers every record.
 */
export function coverageOf({
  filtered,
  viaGlobalRule,
}: {
  /** The procedure's result is filtered per caller (team-scoped list/record). */
  filtered: boolean;
  /** The caller holds the procedure's rule globally. */
  viaGlobalRule: boolean;
}): ReadCoverage {
  return filtered && !viaGlobalRule ? "visible" : "all";
}

/**
 * The headline of an empty result: "No incidents yet" when the caller sees
 * everything, "No incidents you can see" when the result is filtered to their
 * grants (an empty filtered list is not a global all-clear).
 */
export function emptyStateTitle({
  resource,
  scope,
}: {
  /** Plural noun, e.g. "incidents". */
  resource: string;
  scope: ReadCoverage;
}): string {
  return scope === "visible" ? `No ${resource} you can see` : `No ${resource} yet`;
}

/**
 * The data of a read when it is ready, else `undefined`. For a value that has
 * a neutral fallback (a form's prefill, a picker's options, a chart series):
 * NEVER feed it into an empty state, which needs the read's `error` / `denied`
 * states handled first (`scripts/no-false-all-clear.test.ts`).
 */
export function readyData<TData>(read: ReadState<TData>): TData | undefined {
  return read.state === "ready" ? read.data : undefined;
}

/** The codes with which the server refuses to show something, or has nothing. */
const REFUSAL_CODES: ReadonlySet<unknown> = new Set([
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
]);

/**
 * PURE: the server ANSWERED, and the answer is "not for you" or "there is
 * none". Anything else (a network error, a 500) is a failure worth a retry.
 */
export function isRefusal(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    REFUSAL_CODES.has(error.code)
  );
}

/**
 * PURE: ONE object cannot be shown, because it does not exist or because the
 * caller may not see it. A page renders `NotFound` for both, before it looks at
 * the other states: a different answer for a hidden object would tell the
 * caller that it exists.
 *
 * @example
 * const read = usePluginClient(IncidentApi).getIncident.useGatedQuery({ id });
 * if (isObjectMissing(read)) return <NotFound subject="incident" backTo={{ label: "Incidents", to: "/incidents" }} />;
 */
export function isObjectMissing(read: ReadState<unknown>): boolean {
  if (read.state === "denied") return true;
  if (read.state === "error") return isRefusal(read.error);
  return read.state === "ready" && (read.data === null || read.data === undefined);
}

/**
 * PURE: a read whose ready data is `map(data)`; every other state (and the
 * controls) passes through unchanged. Call it in render (or memoize the map).
 */
export function mapRead<TData, TMapped>(
  read: GatedRead<TData>,
  map: (data: TData) => TMapped,
): GatedRead<TMapped> {
  if (read.state !== "ready") return read;
  return { ...read, data: map(read.data) };
}

/**
 * PURE: ONE read from several (a fan-out merged into one panel). Loading while
 * any loads, denied when any is denied, an error when any failed (the first),
 * ready with `combine(datas)` when all are ready; the scope is `visible` when
 * any is. `refetch` re-runs the failed (else all) reads. With no reads at all
 * the result is ready with `combine([])`.
 */
export function mergeReads<TData, TMerged>({
  reads,
  combine,
}: {
  reads: readonly GatedRead<TData>[];
  combine: (datas: TData[]) => TMerged;
}): GatedRead<TMerged> {
  const failed = reads.filter((read) => read.state === "error");
  const controls: ReadControls = {
    refetch: () =>
      Promise.all((failed.length > 0 ? failed : reads).map((read) => read.refetch())),
    isFetching: reads.some((read) => read.isFetching),
    allowed: reads.every((read) => read.allowed),
    accessLoading: reads.some((read) => read.accessLoading),
  };
  if (reads.some((read) => read.state === "loading")) {
    return { ...controls, state: "loading" };
  }
  if (reads.some((read) => read.state === "denied")) {
    return { ...controls, state: "denied" };
  }
  const firstFailure = failed[0];
  if (firstFailure?.state === "error") {
    return { ...controls, state: "error", error: firstFailure.error };
  }
  const ready = reads.filter(
    (read): read is Extract<GatedRead<TData>, { state: "ready" }> => read.state === "ready",
  );
  if (reads.length > 0 && ready.length === 0) return { ...controls, state: "idle" };
  const refreshError = ready.find((read) => read.refreshError)?.refreshError;
  return {
    ...controls,
    state: "ready",
    data: combine(ready.map((read) => read.data)),
    scope: ready.some((read) => read.scope === "visible") ? "visible" : "all",
    isPlaceholderData: ready.some((read) => read.isPlaceholderData),
    dataUpdatedAt: Math.max(0, ...ready.map((read) => read.dataUpdatedAt)),
    ...(refreshError ? { refreshError } : {}),
  };
}

const NO_REFETCH = (): Promise<unknown> => Promise.resolve();

/**
 * A read with a fixed state, for stories, tests and static previews (no
 * query behind it). `refetch` defaults to a no-op.
 *
 * @example
 * staticRead({ state: "ready", data: [] })
 * staticRead({ state: "error", error: new Error("backend down") })
 */
export function staticRead<TData>(
  read:
    | { state: "denied" | "loading" | "idle" }
    | { state: "error"; error: Error }
    | { state: "ready"; data: TData; scope?: ReadCoverage; refreshError?: Error },
  controls: Partial<ReadControls> = {},
): GatedRead<TData> {
  const base: ReadControls = {
    refetch: NO_REFETCH,
    isFetching: false,
    allowed: read.state !== "denied",
    accessLoading: false,
    ...controls,
  };
  if (read.state === "ready") {
    return {
      ...base,
      state: "ready",
      data: read.data,
      scope: read.scope ?? "all",
      isPlaceholderData: false,
      dataUpdatedAt: 0,
      ...(read.refreshError ? { refreshError: read.refreshError } : {}),
    };
  }
  if (read.state === "error") return { ...base, state: "error", error: read.error };
  return { ...base, state: read.state };
}
