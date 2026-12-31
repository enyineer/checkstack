import {
  RefreshIntervalSchema,
  TimeExpressionSchema,
  type TimeRange,
} from "@checkstack/common";

/**
 * Dashboard view state lives in the URL (`?from=now-6h&to=now&refresh=30`) so
 * a link shares exactly what you see - like Grafana.
 */
export interface DashboardUrlState {
  timeRange?: TimeRange;
  refreshSeconds?: number;
  /** Panel opened in the full-screen viewer. */
  viewPanel?: string;
}

export function readUrlState({
  params,
}: {
  params: URLSearchParams;
}): DashboardUrlState {
  const state: DashboardUrlState = {};
  const from = TimeExpressionSchema.safeParse(params.get("from") ?? "");
  const to = TimeExpressionSchema.safeParse(params.get("to") ?? "");
  if (from.success && to.success) {
    state.timeRange = { from: from.data, to: to.data };
  }
  const refreshRaw = params.get("refresh");
  if (refreshRaw !== null) {
    const refresh = RefreshIntervalSchema.safeParse(Number(refreshRaw));
    if (refresh.success) state.refreshSeconds = refresh.data;
  }
  const viewPanel = params.get("viewPanel");
  if (viewPanel) state.viewPanel = viewPanel;
  return state;
}

/** Return new params with the given state applied (others untouched). */
export function writeUrlState({
  params,
  state,
}: {
  params: URLSearchParams;
  state: DashboardUrlState;
}): URLSearchParams {
  const next = new URLSearchParams(params);
  if (state.timeRange) {
    next.set("from", state.timeRange.from);
    next.set("to", state.timeRange.to);
  }
  // "Off" (0) is written too: a missing value means the dashboard's default.
  if (state.refreshSeconds !== undefined) {
    next.set("refresh", String(state.refreshSeconds));
  }
  if ("viewPanel" in state) {
    if (state.viewPanel) next.set("viewPanel", state.viewPanel);
    else next.delete("viewPanel");
  }
  return next;
}
