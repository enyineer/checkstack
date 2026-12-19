import React from "react";
import type { DataTableFacetOption } from "@checkstack/ui";
import { describeRunSubject } from "./run-labels";

/**
 * Run outcome, as pills: the whole point of this page is scanning for the runs
 * that went wrong, so every outcome stays one click away rather than behind a
 * dropdown. Options mirror `RunStatusSchema`, which is what the query filters on.
 */
export const RUN_STATUS_FACET_ID = "status";
export const RUN_STATUS_OPTIONS: readonly DataTableFacetOption[] = [
  { value: "running", label: "Running" },
  { value: "success", label: "Success" },
  { value: "failed", label: "Failed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "waiting", label: "Waiting" },
];

/**
 * What a run was about, readably: the trigger's display name, and the
 * subject derived from its payload ("OPS-1 · closed", a system or incident).
 */
export const RunTriggerCell: React.FC<{
  run: {
    triggerEventId: string;
    triggerPayload: Record<string, unknown>;
    contextKey: string | null;
  };
  triggerName: (eventId: string) => string;
}> = ({ run, triggerName }) => {
  const subject = describeRunSubject({ payload: run.triggerPayload, contextKey: run.contextKey });
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate text-xs">
        {run.triggerEventId ? triggerName(run.triggerEventId) : "Manual run"}
      </span>
      {subject && (
        <span className="truncate text-xs text-muted-foreground">{subject}</span>
      )}
    </div>
  );
};
