import React from "react";
import { ListEmptyState } from "./ListEmptyState";
import { QueryErrorState } from "./QueryErrorState";
import { Skeleton } from "./Skeleton";

/**
 * The slice of a TanStack query result {@link QueryBoundary} reads. Structural,
 * so the UI kit needs no TanStack dependency: any `useQuery` result fits.
 */
export interface QueryBoundaryQuery<TData> {
  data: TData | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
  /**
   * TanStack's `fetchStatus`. `"idle"` with no data means the query is
   * disabled (`enabled: false`): it will not load, so no skeleton is shown.
   */
  fetchStatus?: string;
}

/** The shipped default: an array (or an `{ items }` page) is empty at length 0. */
export function isEmptyQueryData(data: unknown): boolean {
  if (Array.isArray(data)) return data.length === 0;
  return false;
}

/**
 * What a {@link QueryBoundary} renders for a query state. Pure and exported so
 * the ladder's precedence (loading, then error, then empty, then data) is
 * unit-tested without a DOM.
 */
export type QueryBoundaryState<TData> =
  | { kind: "loading" }
  | { kind: "error"; error: unknown }
  | { kind: "empty" }
  | { kind: "idle" }
  | { kind: "missing" }
  | { kind: "data"; data: TData };

export function resolveQueryBoundaryState<TData>({
  query,
  queries = [],
  isEmpty,
  isMissing,
  checkEmpty,
}: {
  query: QueryBoundaryQuery<TData>;
  /** Further queries the body also needs: they gate loading and error too. */
  queries?: QueryBoundaryQuery<unknown>[];
  isEmpty: (data: TData) => boolean;
  /** `isError || !x` for detail pages: true renders the missing state. */
  isMissing?: (data: TData) => boolean;
  /** Whether the caller asked for an empty state at all. */
  checkEmpty: boolean;
}): QueryBoundaryState<TData> {
  const all: QueryBoundaryQuery<unknown>[] = [query, ...queries];
  if (all.some((q) => q.isLoading)) return { kind: "loading" };
  const failed = all.find((q) => q.isError);
  if (failed) return { kind: "error", error: failed.error };
  if (query.data === undefined) {
    // A disabled query will never load: idle, not a skeleton forever.
    if (query.fetchStatus === "idle") return { kind: "idle" };
    // Settled without data and without an error: still pending.
    return { kind: "loading" };
  }
  if (all.some((q) => q.data === undefined && q.fetchStatus !== "idle")) {
    return { kind: "loading" };
  }
  if (isMissing?.(query.data)) return { kind: "missing" };
  if (checkEmpty && isEmpty(query.data)) return { kind: "empty" };
  return { kind: "data", data: query.data };
}

export interface QueryBoundaryProps<TData> {
  query: QueryBoundaryQuery<TData>;
  /**
   * Further queries the body also needs. Loading while any loads, an error if
   * any fails (retry refetches the failed ones). `query` supplies the data.
   */
  queries?: QueryBoundaryQuery<unknown>[];
  /**
   * What the query loads, plural ("health checks"): names the error headline
   * ("Could not load health checks") and the default empty state
   * ("No health checks yet"). Omit it for the generic "Something went wrong"
   * error headline (and "items" in the default empty state).
   */
  resource?: string;
  /** Skeleton shown while loading; mimic the final layout. Default: one card. */
  loading?: React.ReactNode;
  /**
   * Shown instead of the body when the data is empty. Pass a node for a custom
   * empty state, or `{ description, actions, icon }` to tune the default
   * {@link ListEmptyState}. Omit it to render the body for empty data too.
   */
  empty?:
    | React.ReactNode
    | {
        description?: React.ReactNode;
        actions?: React.ReactNode;
        icon?: React.ReactNode;
      };
  /**
   * What "empty" means for this data. Default: an empty array. Give it for
   * `{ items: [] }` pages or filtered views.
   */
  isEmpty?: (data: TData) => boolean;
  /**
   * Shown when the query is disabled (`fetchStatus === "idle"`, no data).
   * Default: the `missing` state when `isMissing` is given, else the `empty`
   * state, else nothing.
   */
  idle?: React.ReactNode;
  /**
   * Detail pages: `(data) => !data.record` renders `missing` (default: the
   * error state) instead of the body, so `isError || !record` is one prop.
   */
  isMissing?: (data: TData) => boolean;
  /** Shown when `isMissing` is true. Default: the generic error state. */
  missing?: React.ReactNode;
  /** The body, rendered with the loaded data. */
  children: (data: TData) => React.ReactNode;
}

/** Whether `empty` is a `{ description, actions, icon }` preset, not a node. */
function isEmptyPreset(
  empty: QueryBoundaryProps<unknown>["empty"],
): empty is {
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
} {
  return (
    typeof empty === "object" &&
    empty !== null &&
    !React.isValidElement(empty) &&
    Object.getPrototypeOf(empty) === Object.prototype
  );
}

function renderEmpty({
  empty,
  resource,
}: {
  empty: QueryBoundaryProps<unknown>["empty"];
  resource?: string;
}): React.ReactElement {
  if (empty === undefined) return <></>;
  return isEmptyPreset(empty) ? (
    <ListEmptyState resource={resource ?? "items"} {...empty} />
  ) : (
    <>{empty}</>
  );
}

/**
 * QueryBoundary - the loading / error / empty / data ladder of a query, in one
 * place. Replaces the hand-written
 * `isLoading ? skeleton : isError ? <QueryErrorState/> : empty ? <ListEmptyState/> : body`
 * chain; see "Query states" in the list-states guide.
 *
 * ```tsx
 * <QueryBoundary
 *   query={checks}
 *   resource="health checks"
 *   loading={<HealthCheckListSkeleton />}
 *   empty={{ description: "Create a check to start monitoring." }}
 *   isEmpty={(data) => data.items.length === 0}
 * >
 *   {(data) => <HealthCheckList items={data.items} />}
 * </QueryBoundary>
 * ```
 */
export function QueryBoundary<TData>({
  query,
  queries,
  resource,
  loading,
  empty,
  idle,
  isEmpty = isEmptyQueryData,
  isMissing,
  missing,
  children,
}: QueryBoundaryProps<TData>): React.ReactElement {
  const state = resolveQueryBoundaryState({
    query,
    queries,
    isMissing,
    isEmpty,
    checkEmpty: empty !== undefined,
  });

  switch (state.kind) {
    case "loading": {
      return <>{loading ?? <Skeleton variant="card" />}</>;
    }
    case "error": {
      return (
        <QueryErrorState
          error={state.error}
          resource={resource}
          onRetry={() => {
            for (const q of [query, ...(queries ?? [])]) {
              if (q.isError) void q.refetch();
            }
          }}
        />
      );
    }
    case "idle":
    case "missing": {
      if (state.kind === "idle" && idle !== undefined) return <>{idle}</>;
      // A disabled query has no record: with `isMissing` that is "missing".
      if (state.kind === "idle" && isMissing === undefined) {
        return renderEmpty({ empty, resource });
      }
      if (missing !== undefined) return <>{missing}</>;
      return (
        <QueryErrorState
          error={query.error}
          resource={resource}
          onRetry={() => {
            void query.refetch();
          }}
        />
      );
    }
    case "empty": {
      return renderEmpty({ empty, resource });
    }
    case "data": {
      return <>{children(state.data)}</>;
    }
  }
}
