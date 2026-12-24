import { loadErrorText, userFacingError } from "@checkstack/common";
import type { DataFrame } from "@checkstack/dashboards-common";
import type { GatedRead } from "@checkstack/frontend-api";

/** One query's read, by ref id (what a panel's query chain produces). */
export interface PanelQueryRead {
  refId: string;
  read: GatedRead<DataFrame[]>;
  /**
   * Set when the query cannot run YET because the reader still has to choose
   * something (a system). It is a prompt, not a failure: the body shows a
   * neutral "pick a system" state, never the error state.
   */
  needsInput?: string;
  /** The data source is not installed: an error that trying again cannot fix. */
  notInstalled?: boolean;
}

/** A query of the panel that failed. */
export interface PanelQueryProblem {
  refId: string;
  /** Put into words where it is shown (`QueryErrorState`), never here. */
  error: Error;
}

/**
 * What a panel body shows. A failed or denied query never feeds the
 * visualization an empty frame list (that would draw "no data", a false
 * all-clear): only READY reads become frames.
 */
export type PanelBodyState =
  | { kind: "loading" }
  | { kind: "denied" }
  /** Nothing to draw until the reader picks something (a neutral prompt). */
  | { kind: "needs-input"; message: string }
  | { kind: "not-installed" }
  | { kind: "error"; problems: PanelQueryProblem[] }
  | { kind: "data"; frames: DataFrame[] };

/** What a panel says about its queries besides drawing their data. */
export interface PanelQueryStatus {
  /** A query is in flight (initial load or background refresh). */
  fetching: boolean;
  /** Queries that failed. */
  errors: PanelQueryProblem[];
  /** Queries the caller may not read (refused by the app or by the server). */
  denied: string[];
}

/** PURE: how the queries of a panel went, from their reads. */
export function panelQueryStatus({
  results,
}: {
  results: readonly PanelQueryRead[];
}): PanelQueryStatus {
  const errors: PanelQueryProblem[] = [];
  const denied: string[] = [];
  for (const { refId, read } of results) {
    if (read.state === "denied") denied.push(refId);
    if (read.state !== "error") continue;
    if (userFacingError({ error: read.error }).kind === "denied") denied.push(refId);
    else errors.push({ refId, error: read.error });
  }
  return {
    fetching: results.some(
      ({ read }) => read.isFetching || read.state === "loading",
    ),
    errors,
    denied,
  };
}

/**
 * PURE: the body of a panel from its query reads.
 *
 * - Any READY read: the visualization draws the ready frames (the failed or
 *   denied queries are named under it, see `partialResultNote`).
 * - Otherwise a query that needs the reader to pick something (a system):
 *   the neutral "needs input" prompt, never an error.
 * - Otherwise a query still loading (or not started yet): loading.
 * - Otherwise a failed query: the error state, never "no data".
 * - Otherwise a denied query: "no access".
 * - Otherwise no data source is installed: that, without "Try again".
 * - No queries at all: data with no frames (text panels, dividers).
 */
export function panelBodyState({
  results,
}: {
  results: readonly PanelQueryRead[];
}): PanelBodyState {
  if (results.length === 0) return { kind: "data", frames: [] };
  const ready = results.flatMap(({ read }) =>
    read.state === "ready" ? [read.data] : [],
  );
  if (ready.length > 0) return { kind: "data", frames: ready.flat() };
  const prompt = results.find(({ needsInput }) => needsInput !== undefined);
  if (prompt?.needsInput !== undefined) {
    return { kind: "needs-input", message: prompt.needsInput };
  }
  if (
    results.some(
      ({ read }) => read.state === "loading" || read.state === "idle",
    )
  ) {
    return { kind: "loading" };
  }
  const problems = panelQueryStatus({
    results: results.filter(({ notInstalled }) => !notInstalled),
  }).errors;
  if (problems.length > 0) return { kind: "error", problems };
  return results.every(({ notInstalled }) => notInstalled)
    ? { kind: "not-installed" }
    : { kind: "denied" };
}

function queryNames(refIds: string[]): string {
  return `${refIds.length === 1 ? "query" : "queries"} ${refIds.join(", ")}`;
}

/**
 * PURE: the line under a panel that draws only some of its queries, so a chart
 * never looks complete when it is not. `undefined` when nothing is missing (or
 * nothing is drawn: the body then says why).
 */
export function partialResultNote({
  results,
}: {
  results: readonly PanelQueryRead[];
}): string | undefined {
  if (!results.some(({ read }) => read.state === "ready")) return undefined;
  const { errors, denied } = panelQueryStatus({ results });
  const waiting = results.flatMap(({ refId, needsInput }) =>
    needsInput === undefined ? [] : [refId],
  );
  const parts = [
    ...(errors.length > 0
      ? [loadErrorText({ thing: queryNames(errors.map(({ refId }) => refId)) })]
      : []),
    ...(denied.length > 0 ? [`You do not have access to ${queryNames(denied)}.`] : []),
    ...(waiting.length > 0 ? [`No system picked for ${queryNames(waiting)}.`] : []),
  ];
  return parts.length === 0 ? undefined : parts.join(" ");
}
