import React, {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGlobalScope, usePageContext } from "@checkstack/frontend-api";
import { useSignalConnection } from "@checkstack/signal-frontend";
import { FreshnessIndicator, usePerformance } from "@checkstack/ui";
import {
  freshnessState,
  isFailedPageQuery,
  readPageQueries,
  type PageReads,
} from "./freshness.logic";
import { scopeReconnectStore } from "./scope/reconnect-store";

const NOTHING_READ: PageReads = { oldestAt: undefined, failed: false };

/**
 * The page's own reads, taken from the query cache at most once per
 * `intervalMs` (the cache emits on every fetch; the marker only needs a coarse
 * "updated 5 min ago").
 */
function usePageReads({ intervalMs }: { intervalMs: number }): PageReads {
  const queryClient = useQueryClient();
  const [reads, setReads] = useState<PageReads>(NOTHING_READ);
  useEffect(() => {
    const cache = queryClient.getQueryCache();
    let pending: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      pending = undefined;
      const next = readPageQueries({ queries: cache.getAll() });
      setReads((prev) =>
        prev.failed === next.failed &&
        prev.oldestAt?.getTime() === next.oldestAt?.getTime()
          ? prev
          : next,
      );
    };
    read();
    const unsubscribe = cache.subscribe((event) => {
      // A failure is shown at once, not at the next tick.
      if (event.type === "updated" && event.action.type === "error") {
        if (pending !== undefined) clearTimeout(pending);
        pending = setTimeout(read, 0);
        return;
      }
      if (pending === undefined) pending = setTimeout(read, intervalMs);
    });
    return () => {
      unsubscribe();
      if (pending !== undefined) clearTimeout(pending);
    };
  }, [queryClient, intervalMs]);
  return reads;
}

/**
 * The top bar's "Live · updated 5 min ago" / "Paused at 14:22" marker, or "Some
 * data could not be loaded" with "Try again". Live means the realtime socket is
 * up; "updated" is the age of the oldest data on THIS page. Clicking toggles
 * the pause of the global scope. A page without content (not found, no access)
 * has nothing that could be fresh, so it shows nothing.
 */
export function FreshnessMarker({
  className,
  readOnly = false,
}: {
  className?: string;
  /** A wall screen: say it, but offer no button. */
  readOnly?: boolean;
}): React.ReactElement | null {
  const { isLowPower } = usePerformance();
  const queryClient = useQueryClient();
  const { hasContent } = usePageContext();
  const { isConnected } = useSignalConnection();
  const reads = usePageReads({ intervalMs: isLowPower ? 15_000 : 5000 });
  const scope = useGlobalScope();
  const reconnectedAt = useSyncExternalStore(
    scopeReconnectStore.subscribe,
    scopeReconnectStore.reconnectedAt,
  );
  const retry = useCallback(() => {
    void queryClient.refetchQueries({ predicate: isFailedPageQuery });
  }, [queryClient]);
  if (!hasContent) return null;
  const state = freshnessState({
    isConnected,
    reads,
    paused: scope.paused,
    reconnectedAt,
  });
  return (
    <FreshnessIndicator
      mode={state.mode}
      updatedAt={state.updatedAt}
      pausedAt={state.pausedAt}
      onToggle={readOnly ? undefined : scope.paused ? scope.resume : scope.pause}
      onRetry={readOnly ? undefined : retry}
      className={className}
    />
  );
}
