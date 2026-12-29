import type { MutationToast } from "./mutation-feedback";

/**
 * What a plugin may pass to a read or a write, and what it gets back. These are
 * Checkstack's own types on purpose: the query library behind them is an
 * implementation detail, so a new major of it never breaks a plugin
 * (`scripts/third-party-types.test.ts`).
 */

/** The options a gate-fused read takes besides its input. */
export interface GatedReadOptions<TOutput> {
  /**
   * `false` keeps the read off the wire. A boolean, never a function: the read
   * fires only when this AND the access verdict allow it.
   */
  enabled?: boolean;
  /** How long a loaded answer counts as fresh, in milliseconds. */
  staleTime?: number;
  /**
   * How long an unused answer stays in memory, in milliseconds. `0` for a form
   * that is seeded once from the read, so it never starts from an old answer.
   */
  gcTime?: number;
  /**
   * Ask again every so many milliseconds, `false` for never. As a function it
   * decides from the last answer (`undefined` before the first one), e.g. to
   * poll only while a job runs.
   */
  refetchInterval?: number | false | ((data: TOutput | undefined) => number | false);
  /** Keep asking while the browser tab is hidden. */
  refetchIntervalInBackground?: boolean;
  /**
   * Keep showing the previous input's data while a new input loads; the read
   * stays `ready` with `isPlaceholderData`. An error or a denial is never
   * hidden behind it.
   */
  keepPrevious?: boolean;
  /**
   * Stay `ready` with the last answer when asking AGAIN fails. For a read that
   * seeds a form: the error state would take the form off the page, and what
   * was typed with it. The first load still reports its failure, and so does a
   * refusal. The failure stands in `refreshError`: a page that also shows a
   * current state must say so (`QueryBoundary` does, else `RefreshFailedNotice`).
   */
  keepOnError?: boolean;
  /** `false` reports the first failure instead of trying again. */
  retry?: false;
  /**
   * `"plugin"` refreshes this read on every signal of its plugin, although its
   * input names a resource. A list whose input names no resource never needs it.
   */
  signalScope?: "plugin";
}

/** Callbacks of one `mutate` / `mutateAsync` call, run after those of the hook. */
export interface MutateCallbacks<TInput, TOutput, TContext = unknown> {
  onSuccess?: (data: TOutput, variables: TInput, context: TContext | undefined) => void;
  onError?: (error: Error, variables: TInput, context: TContext | undefined) => void;
  onSettled?: (
    data: TOutput | undefined,
    error: Error | null,
    variables: TInput,
    context: TContext | undefined,
  ) => void;
}

/**
 * Options of a wrapped mutation: the life-cycle callbacks plus the declarative
 * `toast` feedback (`{ ok?, fail }`), shown by the wrapper so no call site
 * hand-writes `onSuccess` / `onError` toasts. A returned promise is awaited.
 */
export interface MutationProcedureOptions<TInput, TOutput, TContext> {
  /** Runs before the request. What it returns is the `context` of the others. */
  onMutate?: (variables: TInput) => TContext | Promise<TContext>;
  onSuccess?: (data: TOutput, variables: TInput, context: TContext) => unknown;
  onError?: (error: Error, variables: TInput, context: TContext | undefined) => unknown;
  onSettled?: (
    data: TOutput | undefined,
    error: Error | null,
    variables: TInput,
    context: TContext | undefined,
  ) => unknown;
  /** Success / failure toasts of the mutation. See {@link MutationToast}. */
  toast?: MutationToast<TOutput, TInput>;
  /**
   * Set `false` ONLY for a mutation that changes nothing any read of its
   * plugin shows (e.g. stamping a visit whose answer comes back in the
   * response). By default a success invalidates every query of the owning
   * plugin, which refetches reads that were just loaded.
   */
  invalidatesPluginQueries?: boolean;
}

/** The arguments of `mutate`: the input is optional when it may be `undefined`. */
export type MutateArguments<TInput, TOutput, TContext> = undefined extends TInput
  ? [variables?: TInput, callbacks?: MutateCallbacks<TInput, TOutput, TContext>]
  : [variables: TInput, callbacks?: MutateCallbacks<TInput, TOutput, TContext>];

/** A write, as `useMutation` returns it. */
export interface MutationResult<TInput, TOutput, TContext = unknown> {
  /** Send the write. A failure goes to `onError` / `toast`, it never throws. */
  mutate: (...args: MutateArguments<TInput, TOutput, TContext>) => void;
  /** Send the write and wait for it. Rejects when it fails. */
  mutateAsync: (...args: MutateArguments<TInput, TOutput, TContext>) => Promise<TOutput>;
  /** Forget the last result and go back to `idle`. */
  reset: () => void;
  data: TOutput | undefined;
  error: Error | null;
  /** The input of the last call. */
  variables: TInput | undefined;
  status: "idle" | "pending" | "success" | "error";
  isIdle: boolean;
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
}

/** The pages a "load more" read has loaded so far. */
export interface PagedData<TPage, TPageParam = unknown> {
  pages: TPage[];
  pageParams: TPageParam[];
}

/**
 * The cached answer of ONE read, for an optimistic update: change it in
 * `onMutate`, undo it in `onError`, invalidate it in `onSettled`.
 */
export interface CachedRead<TOutput> {
  /**
   * Stop a running refetch, change the cached answer and return how to undo
   * that. Does nothing when the read has no answer yet.
   */
  patch: (update: (current: TOutput) => TOutput) => Promise<() => void>;
  /** Ask the server again. */
  invalidate: () => Promise<void>;
}
