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
}

/** A query of the panel that did not produce data, for the header badges. */
export interface PanelQueryProblem {
  refId: string;
  message: string;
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
  | { kind: "error"; problems: PanelQueryProblem[] }
  | { kind: "data"; frames: DataFrame[] };

/** What a panel's header shows next to its title. */
export interface PanelHeaderState {
  /** A query is in flight (initial load or background refresh). */
  fetching: boolean;
  /** Queries that failed (the error badge). */
  errors: PanelQueryProblem[];
  /** Queries the caller may not read (the no-access badge). */
  denied: string[];
}

/** PURE: the header badges of a panel from its query reads. */
export function panelHeaderState({
  results,
}: {
  results: readonly PanelQueryRead[];
}): PanelHeaderState {
  const errors: PanelQueryProblem[] = [];
  const denied: string[] = [];
  for (const { refId, read } of results) {
    if (read.state === "error") errors.push({ refId, message: read.error.message });
    if (read.state === "denied") denied.push(refId);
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
 *   denied queries are reported by the header badges).
 * - Otherwise a query that needs the reader to pick something (a system):
 *   the neutral "needs input" prompt, never an error.
 * - Otherwise a query still loading (or not started yet): loading.
 * - Otherwise a failed query: the error state, never "no data".
 * - Otherwise every query is denied: "no access".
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
  const problems = panelHeaderState({ results }).errors;
  if (problems.length > 0) return { kind: "error", problems };
  return { kind: "denied" };
}
