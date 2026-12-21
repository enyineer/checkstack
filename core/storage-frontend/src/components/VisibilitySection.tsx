import React from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { AdapterInfo, PodVisibility } from "@checkstack/storage-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Badge,
  IdText,
} from "@checkstack/ui";
import { visibilitySummary } from "../storage.logic";

export interface VisibilitySectionProps {
  visibility: readonly PodVisibility[];
  adapters: readonly AdapterInfo[];
}

/** Whether every running instance reaches the same files through a shared folder. */
export const VisibilitySection: React.FC<VisibilitySectionProps> = ({
  visibility,
  adapters,
}) => (
  <div className="space-y-3">
    {visibility.map((entry) => {
      const summary = visibilitySummary({ visibility: entry });
      const name =
        adapters.find((adapter) => adapter.id === entry.adapterId)
          ?.displayName ?? "Unknown adapter";
      return (
        <div
          key={entry.adapterId}
          className="rounded-md border border-border bg-card p-4 space-y-3"
        >
          <p className="text-base font-bold">{name}</p>
          {summary.tone === "warning" ? (
            <Alert variant="warning">
              <AlertIcon>
                <AlertTriangle />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>{summary.headline}</AlertTitle>
                <AlertDescription>
                  {entry.warning}
                  <ul className="mt-2 list-disc pl-5">
                    {summary.blind.map((pod) => (
                      <li key={pod.podId}>
                        {pod.thisPod ? "This server" : <IdText value={pod.podId} />}{" "}
                        cannot see{" "}
                        {pod.missing.join(", ")}
                      </li>
                    ))}
                  </ul>
                </AlertDescription>
              </AlertContent>
            </Alert>
          ) : (
            <p className="flex items-start gap-2 text-sm">
              {summary.tone === "ok" && (
                <CheckCircle2
                  className="mt-0.5 size-4 shrink-0 text-status-up-text"
                  aria-hidden
                />
              )}
              {summary.headline}
            </p>
          )}
          <ul className="flex flex-wrap gap-2 text-sm">
            {entry.pods.map((pod) => (
              <li
                key={pod.podId}
                className="flex items-center gap-1.5 rounded border border-border bg-surface-inset px-2 py-1"
              >
                {pod.thisPod ? (
                  <span className="font-medium">This server</span>
                ) : (
                  <IdText value={pod.podId} />
                )}
                <Badge
                  variant={
                    pod.missingPodIds.length === 0 ? "outline" : "destructive"
                  }
                >
                  {pod.missingPodIds.length === 0
                    ? "Reaches every server"
                    : `Cannot reach ${pod.missingPodIds.length}`}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      );
    })}
  </div>
);
