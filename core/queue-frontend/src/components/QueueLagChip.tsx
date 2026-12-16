import React from "react";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { cn, statusKindStyles } from "@checkstack/ui";
import { queueLagChipText } from "./queue-lag.logic";
import { useQueueLag } from "./useQueueLag";

/**
 * Home's warning chip in the verdict bar (fills `HomeVerdictWarningSlot`):
 * "Queue lag · 1,204 pending". Shown only to a caller who may read the queue
 * lag and only while the queue lags; critical lag reads as Down, warning as
 * Degraded. Never a green or empty chip: no lag, no chip.
 */
export const QueueLagChip: React.FC = () => {
  const { state, pending, severity } = useQueueLag();
  if (state !== "ready" || severity === "none") return null;
  const critical = severity === "critical";
  const Icon = critical ? AlertCircle : AlertTriangle;
  return (
    <span
      role="status"
      title={
        critical
          ? "Queue backlog critical. Consider scaling or reducing load."
          : "Queue building up. Some jobs may be delayed."
      }
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-sm",
        statusKindStyles[critical ? "down" : "degraded"].text,
      )}
    >
      <Icon aria-hidden className="size-3.5" />
      {queueLagChipText({ pending, severity })}
    </span>
  );
};
