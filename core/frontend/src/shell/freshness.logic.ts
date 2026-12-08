import type { FreshnessMode } from "@checkstack/ui";

/** What the top bar's freshness marker shows. */
export interface FreshnessState {
  mode: FreshnessMode;
  updatedAt?: Date;
  pausedAt?: Date;
}

/**
 * Derive the freshness marker from the realtime connection, the newest
 * signal, the newest query result and the global scope's pause.
 *  - paused (explicit pause or an absolute range) -> "Paused at <time>";
 *  - socket down -> stale ("Reconnecting"), with the last known update;
 *  - otherwise live, "updated <ago>" from the newer of signal and data.
 */
export function freshnessState({
  isConnected,
  lastSignalAt,
  lastDataAt,
  paused,
}: {
  isConnected: boolean;
  lastSignalAt: Date | undefined;
  lastDataAt: Date | undefined;
  paused: { at: Date } | undefined;
}): FreshnessState {
  if (paused !== undefined) return { mode: "paused", pausedAt: paused.at };
  const updatedAt = newest(lastSignalAt, lastDataAt);
  return { mode: isConnected ? "live" : "stale", updatedAt };
}

function newest(a: Date | undefined, b: Date | undefined): Date | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return a.getTime() >= b.getTime() ? a : b;
}

/** Newest `dataUpdatedAt` among queries that have data (0 = none). */
export function newestDataUpdatedAt({
  queries,
}: {
  queries: readonly { dataUpdatedAt: number }[];
}): Date | undefined {
  let max = 0;
  for (const query of queries) {
    if (query.dataUpdatedAt > max) max = query.dataUpdatedAt;
  }
  return max > 0 ? new Date(max) : undefined;
}
