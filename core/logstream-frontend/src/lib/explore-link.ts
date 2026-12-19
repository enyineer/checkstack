/**
 * Single source of truth for the explorer deep-link URL: the search-param names
 * and the pure builder that opens a stream's Explore tab pre-filtered. Both the
 * cross-plugin correlations panel (which BUILDS a link) and
 * `LogStreamDetailPage` (which READS the params and rebuilds them in
 * `goToExplore`) share these names, so a renamed param is a one-line change and
 * a wrong param is caught by a unit test rather than a dead link.
 */

import { buildSignalsHref } from "@checkstack/telemetry-common";

/** Search-param names the explorer deep link uses. */
export const EXPLORE_PARAMS = {
  tab: "tab",
  pattern: "pattern",
  traceId: "traceId",
  from: "from",
  to: "to",
} as const;

/** The `tab` value that selects the Explore tab. */
export const EXPLORE_TAB_VALUE = "explore";

export interface BuildExploreHrefInput {
  streamId: string;
  /** Exact trace-id to pre-filter by. */
  traceId?: string;
  /** Window bounds to pre-fill, so a link to an OLD trace still shows its lines
   * instead of falling back to the last-24h default window. */
  from?: Date;
  to?: Date;
}

/**
 * Link into Explore > Signals (Logs tab) pre-filtered to a stream and a trace
 * id, over an absolute window (`from`/`to` are global scope params, so a link
 * to an OLD trace still shows its lines). Investigation surfaces (the trace
 * view's correlated logs) link here rather than to the stream's own page.
 */
export function buildSignalsLogsHref({
  streamId,
  traceId,
  from,
  to,
}: BuildExploreHrefInput): string {
  const keep = new URLSearchParams();
  if (from) keep.set("from", from.toISOString());
  if (to) keep.set("to", to.toISOString());
  return buildSignalsHref({
    kind: "logs",
    filters: { stream: [streamId], ...(traceId ? { trace: traceId } : {}) },
    keep,
  });
}
