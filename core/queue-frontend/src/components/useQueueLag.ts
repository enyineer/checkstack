import { useState } from "react";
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
 * caller without it is `denied`), then live updates from the lag signal.
 * Shared by the lag alert on the queue settings page and Home's lag chip.
 */
export function useQueueLag(): QueueLag {
  const queueClient = usePluginClient(QueueApi);
  const lag = queueClient.getLagStatus.useGatedQuery(undefined, {
    staleTime: 30_000,
  });
  const lagStatus = readyData(lag);
  const [signalData, setSignalData] = useState<
    { pending: number; severity: LagSeverity } | undefined
  >();
  useSignal(QUEUE_LAG_CHANGED, (payload) => {
    setSignalData({ pending: payload.pending, severity: payload.severity });
  });
  const pending = signalData?.pending ?? lagStatus?.pending ?? 0;
  const severity = signalData?.severity ?? lagStatus?.severity ?? "none";
  if (lag.state === "denied") return { state: "denied", pending, severity };
  if (lag.state === "error") return { state: "error", pending, severity };
  if (lag.state !== "ready") return { state: "loading", pending, severity };
  return { state: "ready", pending, severity };
}
