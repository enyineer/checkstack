import React from "react";
import { Alert, AlertTitle, AlertDescription } from "@checkstack/ui";
import { AlertTriangle, AlertCircle } from "lucide-react";
import { useQueueLag } from "./useQueueLag";

interface QueueLagAlertProps {
  /** Only show if user has queue settings access */
  requireAccess?: boolean;
}

/**
 * Displays a warning alert when queue is lagging (high pending jobs).
 * Uses signal for real-time updates + an initial gated read of the lag status
 * (gated on the queue settings read rule, so a caller without it sees nothing).
 */
export const QueueLagAlert: React.FC<QueueLagAlertProps> = ({
  requireAccess = true,
}) => {
  const { state, pending, severity } = useQueueLag();

  // Don't render if loading, no access, or no lag
  if (state === "loading") {
    return;
  }

  if (requireAccess && state === "denied") {
    return;
  }

  if (severity === "none") {
    return;
  }
  const variant = severity === "critical" ? "error" : "warning";
  const Icon = severity === "critical" ? AlertCircle : AlertTriangle;
  const title =
    severity === "critical" ? "Queue backlog critical" : "Queue building up";
  const description =
    severity === "critical"
      ? `${pending} jobs pending. Consider scaling or reducing load.`
      : `${pending} jobs pending. Some jobs may be delayed.`;

  return (
    <Alert variant={variant} className="mb-4">
      <Icon className="h-5 w-5" />
      <div>
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
      </div>
    </Alert>
  );
};
