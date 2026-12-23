import React, { useEffect, useState } from "react";
import { useGlobalScope } from "@checkstack/frontend-api";
import { useQueryClient } from "@tanstack/react-query";
import {
  useSignalActivity,
  useSignalConnection,
} from "@checkstack/signal-frontend";
import { FreshnessIndicator, usePerformance } from "@checkstack/ui";
import { freshnessState, newestDataUpdatedAt } from "./freshness.logic";

/**
 * Newest `dataUpdatedAt` across the query cache, re-read at most once per
 * `intervalMs` (the cache emits on every fetch; the marker only needs a
 * coarse "updated 5 min ago").
 */
function useNewestDataAt({
  intervalMs,
}: {
  intervalMs: number;
}): Date | undefined {
  const queryClient = useQueryClient();
  const [newest, setNewest] = useState<Date | undefined>();
  useEffect(() => {
    const cache = queryClient.getQueryCache();
    let pending: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      pending = undefined;
      const next = newestDataUpdatedAt({
        queries: cache.getAll().map((query) => query.state),
      });
      setNewest((prev) =>
        prev?.getTime() === next?.getTime() ? prev : next,
      );
    };
    read();
    const unsubscribe = cache.subscribe(() => {
      if (pending === undefined) pending = setTimeout(read, intervalMs);
    });
    return () => {
      unsubscribe();
      if (pending !== undefined) clearTimeout(pending);
    };
  }, [queryClient, intervalMs]);
  return newest;
}

/**
 * The top bar's "Live · updated 5 min ago" / "Paused at 14:22" marker. Live
 * means the realtime socket is up; "updated" is the newer of the last signal
 * and the last query result. Clicking toggles pause of the global scope.
 */
export function FreshnessMarker({
  className,
}: {
  className?: string;
}): React.ReactElement {
  const { isLowPower } = usePerformance();
  const intervalMs = isLowPower ? 15_000 : 5000;
  const { isConnected } = useSignalConnection();
  const { lastSignalAt } = useSignalActivity({ throttleMs: intervalMs });
  const lastDataAt = useNewestDataAt({ intervalMs });
  const scope = useGlobalScope();
  const state = freshnessState({
    isConnected,
    lastSignalAt,
    lastDataAt,
    paused: scope.paused,
  });
  return (
    <FreshnessIndicator
      mode={state.mode}
      updatedAt={state.updatedAt}
      pausedAt={state.pausedAt}
      onToggle={scope.paused ? scope.resume : scope.pause}
      className={className}
    />
  );
}
