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
  | { kind: "data"; data: TData };

export function resolveQueryBoundaryState<TData>({
  query,
  isEmpty,
  checkEmpty,
}: {
  query: QueryBoundaryQuery<TData>;
  isEmpty: (data: TData) => boolean;
  /** Whether the caller asked for an empty state at all. */
  checkEmpty: boolean;
}): QueryBoundaryState<TData> {
  if (query.isLoading) return { kind: "loading" };
  if (query.isError) return { kind: "error", error: query.error };
  // A disabled / not-yet-started query has no data and no error: still pending.
  if (query.data === undefined) return { kind: "loading" };
  if (checkEmpty && isEmpty(query.data)) return { kind: "empty" };
  return { kind: "data", data: query.data };
}

export interface QueryBoundaryProps<TData> {
  query: QueryBoundaryQuery<TData>;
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
  resource,
  loading,
  empty,
  isEmpty = isEmptyQueryData,
  children,
}: QueryBoundaryProps<TData>): React.ReactElement {
  const state = resolveQueryBoundaryState({
    query,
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
            void query.refetch();
          }}
        />
      );
    }
    case "empty": {
      if (empty === undefined) return <></>;
      return isEmptyPreset(empty) ? (
        <ListEmptyState resource={resource ?? "items"} {...empty} />
      ) : (
        <>{empty}</>
      );
    }
    case "data": {
      return <>{children(state.data)}</>;
    }
  }
}
