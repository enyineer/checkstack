import React from "react";
import { timeColumn, type DataTableFacetOption } from "@checkstack/ui";
import {
  RUN_RESULT_LABELS,
  runHasStarted,
  type AutomationRun,
  type RunResult,
} from "@checkstack/automation-common";
import { describeRunSubject } from "./run-labels";

/**
 * The results a list of runs can be narrowed to. The words are the ones on the
 * runs themselves; the query filters on the same values.
 */
export const RUN_STATUS_FACET_ID = "status";
const FILTERED_RESULTS: readonly RunResult[] = [
  "failed",
  "finished_with_errors",
  "success",
  "running",
  "waiting",
  "pending",
  "cancelled",
];
export const RUN_STATUS_OPTIONS: readonly DataTableFacetOption[] = FILTERED_RESULTS.map(
  (value) => ({ value, label: RUN_RESULT_LABELS[value] }),
);

/**
 * When a run started. A run that never did shows that instead, and still sorts
 * by when its event arrived, which is its place in the queue.
 */
export const startedColumn = () => ({
  ...timeColumn<AutomationRun>({
    id: "started",
    header: "Started",
    value: (run) => (runHasStarted(run) ? run.startedAt : undefined),
    empty: "Not started",
    priority: "high",
    card: true,
  }),
  sortValue: (run: AutomationRun) => new Date(run.startedAt).getTime(),
});

/** The line under a run's name: why it went wrong. */
export const RunProblemLine: React.FC<{ problem: string | undefined }> = ({ problem }) =>
  problem === undefined ? null : <span title={problem}>{problem}</span>;

/**
 * What a run was about, readably: the trigger's display name, and the
 * subject derived from its payload ("OPS-1 · closed", a system or incident).
 */
export const RunTriggerCell: React.FC<{
  run: {
    triggerEventId: string;
    triggerPayload: Record<string, unknown>;
  };
  triggerName: (eventId: string) => string;
}> = ({ run, triggerName }) => {
  const subject = describeRunSubject({ payload: run.triggerPayload });
  return (
    <div className="flex min-w-0 flex-col">
      <span className="truncate text-xs">
        {run.triggerEventId ? triggerName(run.triggerEventId) : "Started by hand"}
      </span>
      {subject && (
        <span className="truncate text-xs text-muted-foreground">{subject}</span>
      )}
    </div>
  );
};
