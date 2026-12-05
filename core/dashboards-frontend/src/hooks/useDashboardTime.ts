import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  isRelativeTimeRange,
  resolveTimeRange,
  type ResolvedTimeRange,
  type TimeRange,
} from "@checkstack/dashboards-common";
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
 * Dashboard time state. The URL is the source of truth (shareable links);
 * the dashboard's saved defaults apply when the URL has none. All panels share
 * ONE resolved range, re-resolved on every refresh tick, so identical queries
 * across panels dedupe in the query cache.
 */
export function useDashboardTime({
  defaults,
}: {
  defaults: { timeRange: TimeRange; refreshSeconds: number };
}): DashboardTime {
  const [params, setParams] = useSearchParams();
  const urlState = useMemo(() => readUrlState({ params }), [params]);
  const range = urlState.timeRange ?? defaults.timeRange;
  const refreshSeconds = urlState.refreshSeconds ?? defaults.refreshSeconds;

  // `now` is state so a refresh re-resolves relative ranges; whole seconds keep
  // query keys stable within a tick.
  const [now, setNow] = useState(roundedNow);
  const refresh = useCallback(() => setNow(roundedNow()), []);
  // A range change (picker, back button, shared link) resolves against a fresh now.
  useEffect(() => {
    setNow(roundedNow());
  }, [range.from, range.to]);

  // Auto-refresh only makes sense for ranges that move with the clock.
  const autoRefresh = refreshSeconds > 0 && isRelativeTimeRange({ range });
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
      setParams((prev) => writeUrlState({ params: prev, state: { timeRange: next } }), {
        replace: false,
      }),
    [setParams],
  );
  const setRefreshSeconds = useCallback(
    (seconds: number) =>
      setParams((prev) => writeUrlState({ params: prev, state: { refreshSeconds: seconds } }), {
        replace: true,
      }),
    [setParams],
  );

  return { range, resolved, refreshSeconds, setRange, setRefreshSeconds, refresh };
}
