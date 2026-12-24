import React from "react";
import { StatusBadge, type PageHeaderStatus } from "@checkstack/ui";
import {
  RUN_RESULT_LABELS,
  runResult,
  runResultToKind,
  type RunOutcome,
} from "@checkstack/automation-common";

/**
 * How a run ended, as a status glyph and its word. It takes the run, not a
 * status word: a run that went on after a failed step is stored as `success`,
 * and only `failedSteps` tells that it "Finished with errors".
 */
export const RunStatusPill: React.FC<{
  run: RunOutcome;
  className?: string;
}> = ({ run, className }) => (
  <StatusBadge
    status={runResultToKind(run)}
    className={className}
    size="sm"
    label={RUN_RESULT_LABELS[runResult(run)]}
  />
);

/** The result of a run for its page header. */
export function runPageStatus({ run }: { run: RunOutcome }): PageHeaderStatus {
  return { kind: runResultToKind(run), label: RUN_RESULT_LABELS[runResult(run)] };
}
