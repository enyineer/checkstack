import React from "react";
import type { GatedRead, ReadCoverage } from "@checkstack/frontend-api";
import { ListEmptyState } from "./ListEmptyState";
import { LoadingSkeleton, type LoadingKind } from "./LoadingSkeleton";
import { QueryErrorState } from "./QueryErrorState";
import { RefreshFailedNotice } from "./RefreshFailedNotice";
import { Skeleton } from "./Skeleton";

/**
 * The read a {@link QueryBoundary} renders: what a plugin client's
 * `useGatedQuery` returns (a {@link GatedRead}).
 */
export type QueryBoundaryQuery<TData> = GatedRead<TData>;

/** The shipped default: an array is empty at length 0. */
export function isEmptyQueryData(data: unknown): boolean {
  if (Array.isArray(data)) return data.length === 0;
  return false;
}

/**
 * What a {@link QueryBoundary} renders for a read state. Pure and exported so
 * the ladder's precedence (loading, denied, error, idle, missing, empty, data)
 * is unit-tested without a DOM. A failed or denied read never reaches `empty`:
 * "could not read it" is never shown as "there is nothing".
 */
export type QueryBoundaryState<TData> =
  | { kind: "loading" }
  | { kind: "denied" }
  | { kind: "error"; error: unknown }
  | { kind: "empty"; scope: ReadCoverage }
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
  query: GatedRead<TData>;
  /** Further reads the body also needs: they gate loading, denial and errors too. */
  queries?: GatedRead<unknown>[];
  isEmpty: (data: TData) => boolean;
  /** True renders the missing state (a detail record that does not exist). */
  isMissing?: (data: TData) => boolean;
  /** Whether the caller asked for an empty state at all. */
  checkEmpty: boolean;
}): QueryBoundaryState<TData> {
  const all: GatedRead<unknown>[] = [query, ...queries];
  if (all.some((q) => q.state === "loading")) return { kind: "loading" };
  if (all.some((q) => q.state === "denied")) return { kind: "denied" };
  const failed = all.find((q) => q.state === "error");
  if (failed?.state === "error") return { kind: "error", error: failed.error };
  if (query.state === "idle") return { kind: "idle" };
  if (query.state !== "ready") return { kind: "loading" };
  if (isMissing?.(query.data)) return { kind: "missing" };
  if (checkEmpty && isEmpty(query.data)) return { kind: "empty", scope: query.scope };
  return { kind: "data", data: query.data };
}

/** The `{ description, actions, icon }` preset of the default empty state. */
interface EmptyPreset {
  description?: React.ReactNode;
  actions?: React.ReactNode;
  icon?: React.ReactNode;
}

export interface QueryBoundaryProps<TData> {
  /** The read (`client.proc.useGatedQuery(...)`). */
  query: GatedRead<TData>;
  /**
   * Further reads the body also needs. Loading while any loads, denied when
   * any is denied, an error if any fails (retry refetches the failed ones).
   * `query` supplies the data.
   */
  queries?: GatedRead<unknown>[];
  /**
   * What the query loads, plural ("health checks"): names the error headline
   * ("Could not load the health checks.") and the default empty state
   * ("No health checks yet", or "No health checks you can see" when the
   * result is filtered to the caller's grants). Without it they read "Could not
   * load this." and "No items yet".
   */
  resource?: string;
  /**
   * The loading frame of a page or a big section, by what it becomes: `table`,
   * `cards`, `detail` or `form`. After three seconds it says "Still loading...".
   * Default: one card, for a small section.
   */
  kind?: LoadingKind;
  /** A loading frame of your own, when none of the kinds fits. Wins over `kind`. */
  loading?: React.ReactNode;
  /**
   * Shown when the caller may not read the data. Default: nothing, so a
   * section never shows up for a caller who cannot read its content.
   */
  denied?: React.ReactNode;
  /**
   * Shown instead of the body when the data is empty. Pass a node, a function
   * of the read's scope (`({ scope }) => ...`, to word a filtered result as
   * "nothing you can see"), or `{ description, actions, icon }` to tune the
   * default {@link ListEmptyState}. Omit it to render the body for empty data.
   */
  empty?:
    | React.ReactNode
    | ((props: { scope: ReadCoverage }) => React.ReactNode)
    | EmptyPreset;
  /**
   * What "empty" means for this data. Default: an empty array. Give it for
   * `{ items: [] }` pages or filtered views.
   */
  isEmpty?: (data: TData) => boolean;
  /**
   * Shown when the read is disabled by the caller (`enabled: false`, no
   * data). Default: the `missing` state when `isMissing` is given, else
   * nothing.
   */
  idle?: React.ReactNode;
  /**
   * Detail pages: `(data) => !data.record` renders `missing` (default: the
   * error state) instead of the body.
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
): empty is EmptyPreset {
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
  scope,
}: {
  empty: QueryBoundaryProps<unknown>["empty"];
  resource?: string;
  scope: ReadCoverage;
}): React.ReactElement {
  if (empty === undefined) return <></>;
  if (typeof empty === "function") return <>{empty({ scope })}</>;
  return isEmptyPreset(empty) ? (
    <ListEmptyState resource={resource ?? "items"} scope={scope} {...empty} />
  ) : (
    <>{empty}</>
  );
}

/**
 * QueryBoundary - the loading / denied / error / empty / data ladder of a
 * read, in one place. A failed read renders {@link QueryErrorState}, a denied
 * read renders nothing (or `denied`), and only a READY empty result renders
 * the empty state, so "could not load" is never shown as "nothing here". A read
 * that keeps its data when a refresh fails (`keepOnError`) says so above it. See
 * "Query states" in the list-states guide.
 *
 * ```tsx
 * const stations = usePluginClient(StationApi).listStations.useGatedQuery({});
 * <QueryBoundary
 *   query={stations}
 *   resource="stations"
 *   kind="table"
 *   empty={{ description: "Add a station to start monitoring." }}
 *   isEmpty={(data) => data.items.length === 0}
 * >
 *   {(data) => <ul>{data.items.map((station) => <li key={station.id}>{station.name}</li>)}</ul>}
 * </QueryBoundary>
 * ```
 */
export function QueryBoundary<TData>({
  query,
  queries,
  resource,
  kind,
  loading,
  denied,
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

  // Always the first child, so that it comes and goes without remounting the body.
  const notice = (
    <RefreshFailedNotice
      read={[query, ...(queries ?? [])].find((q) => q.state === "ready" && q.refreshError) ?? query}
      resource={resource}
      className="mb-4"
    />
  );

  switch (state.kind) {
    case "loading": {
      if (loading !== undefined) return <>{loading}</>;
      return kind ? (
        <LoadingSkeleton kind={kind} />
      ) : (
        <div role="status" aria-busy="true" aria-label="Loading">
          <Skeleton variant="card" />
        </div>
      );
    }
    case "denied": {
      return <>{denied ?? null}</>;
    }
    case "error": {
      return (
        <QueryErrorState
          error={state.error}
          resource={resource}
          onRetry={() => {
            for (const q of [query, ...(queries ?? [])]) {
              if (q.state === "error") void q.refetch();
            }
          }}
        />
      );
    }
    case "idle": {
      // The caller disabled the read on purpose (nothing selected yet): that
      // is not a failure, so the empty state may stand in for it.
      if (idle !== undefined) return <>{idle}</>;
      if (isMissing === undefined) {
        return renderEmpty({ empty, resource, scope: "all" });
      }
      return <>{missing ?? null}</>;
    }
    case "missing": {
      if (missing !== undefined) return <>{missing}</>;
      return (
        <QueryErrorState
          error={new Error("Not found")}
          resource={resource}
          onRetry={() => {
            void query.refetch();
          }}
        />
      );
    }
    case "empty": {
      return (
        <>
          {notice}
          {renderEmpty({ empty, resource, scope: state.scope })}
        </>
      );
    }
    case "data": {
      return (
        <>
          {notice}
          {children(state.data)}
        </>
      );
    }
  }
}
