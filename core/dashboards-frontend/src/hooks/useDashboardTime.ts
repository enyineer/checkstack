import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  useGlobalScopeDefaults,
  useGlobalScopeOptional,
} from "@checkstack/frontend-api";
import {
  isRelativeTimeRange,
  resolveTimeRange,
  type ResolvedTimeRange,
  type TimeRange,
} from "@checkstack/common";
import { readUrlState, writeUrlState } from "../lib/url-state";

function roundedNow(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}

export interface DashboardTime {
  range: TimeRange;
  resolved: ResolvedTimeRange;
  refreshSeconds: number;
  setRange: (range: TimeRange) => void;
  setRefreshSeconds: (seconds: number) => void;
  /** Re-resolve `now` and refetch every panel. */
  refresh: () => void;
}

/**
 * Standalone time state for a dashboard rendered OUTSIDE the app shell (the
 * public view): the URL is the source of truth, like the global scope. Its
 * clock only ticks while `enabled`.
 */
function useStandaloneTime({
  defaults,
  enabled,
}: {
  defaults: { timeRange: TimeRange; refreshSeconds: number };
  enabled: boolean;
}): DashboardTime {
  const [params, setParams] = useSearchParams();
  const urlState = useMemo(() => readUrlState({ params }), [params]);
  const range = urlState.timeRange ?? defaults.timeRange;
  const refreshSeconds = urlState.refreshSeconds ?? defaults.refreshSeconds;

  const [now, setNow] = useState(roundedNow);
  const refresh = useCallback(() => setNow(roundedNow()), []);
  useEffect(() => {
    setNow(roundedNow());
  }, [range.from, range.to]);

  const autoRefresh =
    enabled && refreshSeconds > 0 && isRelativeTimeRange({ range });
  useEffect(() => {
    if (!autoRefresh) return;
    const handle = setInterval(refresh, refreshSeconds * 1000);
    return () => clearInterval(handle);
  }, [autoRefresh, refreshSeconds, refresh]);

  const resolved = useMemo(
    () => resolveTimeRange({ range: { from: range.from, to: range.to }, now }),
    [range.from, range.to, now],
  );
  const setRange = useCallback(
    (next: TimeRange) =>
      setParams(
        (prev) => writeUrlState({ params: prev, state: { timeRange: next } }),
        { replace: false },
      ),
    [setParams],
  );
  const setRefreshSeconds = useCallback(
    (seconds: number) =>
      setParams(
        (prev) =>
          writeUrlState({ params: prev, state: { refreshSeconds: seconds } }),
        { replace: true },
      ),
    [setParams],
  );
  return { range, resolved, refreshSeconds, setRange, setRefreshSeconds, refresh };
}

/**
 * Dashboard time state. Inside the app shell it IS the global scope
 * (`useGlobalScope()`: the top bar's time range, `from` / `to` / `refresh`
 * in the URL, pause), with the dashboard's saved settings registered as page
 * defaults. Outside the shell (public dashboards) the same URL params drive
 * a standalone clock. All panels share ONE resolved range, so identical
 * queries across panels dedupe in the query cache.
 */
export function useDashboardTime({
  defaults,
  standalone: forceStandalone = false,
}: {
  defaults: { timeRange: TimeRange; refreshSeconds: number };
  /**
   * Keep this dashboard's own clock even inside the shell: for dashboards
   * pinned to Home, where several dashboards share one page and each shows
   * its saved range. Registers no page defaults.
   */
  standalone?: boolean;
}): DashboardTime {
  const globalScope = useGlobalScopeOptional();
  const scope = forceStandalone ? undefined : globalScope;
  useGlobalScopeDefaults(
    forceStandalone
      ? {}
      : { timeRange: defaults.timeRange, refreshSeconds: defaults.refreshSeconds },
  );
  const standalone = useStandaloneTime({ defaults, enabled: !scope });

  const setRange = useCallback(
    (range: TimeRange) => scope?.setTimeRange({ range }),
    [scope],
  );
  const setRefreshSeconds = useCallback(
    (seconds: number) => scope?.setRefresh({ seconds }),
    [scope],
  );
  if (!scope) return standalone;
  return {
    range: scope.timeRange,
    resolved: { from: scope.resolved.start, to: scope.resolved.end },
    refreshSeconds: scope.refreshSeconds,
    setRange,
    setRefreshSeconds,
    refresh: scope.refresh,
  };
}
