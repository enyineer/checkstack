import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { useSignal } from "@checkstack/signal-frontend";
import {
  QueueApi,
  QUEUE_LAG_CHANGED,
  type LagSeverity,
} from "@checkstack/queue-common";

/** The queue's current lag, live. `state` says whether anything is known. */
export interface QueueLag {
  /** `loading` / `denied` / `error`: nothing to show; `ready`: `pending` and `severity` are real. */
  state: "loading" | "denied" | "error" | "ready";
  pending: number;
  severity: LagSeverity;
}

/**
 * The queue lag: an initial read gated on the queue settings read rule (a
 * caller without it is `denied`), then read again on every lag signal.
 * Shared by the lag alert on the queue settings page and Home's lag chip.
 */
export function useQueueLag(): QueueLag {
  const queueClient = usePluginClient(QueueApi);
  const lag = queueClient.getLagStatus.useGatedQuery(undefined, {
    staleTime: 30_000,
  });
  const lagStatus = readyData(lag);
  useSignal(QUEUE_LAG_CHANGED, () => {
    // The signal carries nothing, so read the numbers again.
    if (lag.state !== "denied") void lag.refetch();
  });
  const pending = lagStatus?.pending ?? 0;
  const severity = lagStatus?.severity ?? "none";
  if (lag.state === "denied") return { state: "denied", pending, severity };
  if (lag.state === "error") return { state: "error", pending, severity };
  if (lag.state !== "ready") return { state: "loading", pending, severity };
  return { state: "ready", pending, severity };
}
