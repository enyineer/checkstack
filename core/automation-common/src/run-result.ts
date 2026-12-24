/**
 * How a run ended, as a person reads it.
 *
 * A run goes on after a failed step when that step is set to "continue on
 * error" and ends with the stored status `success`. That word alone would hide
 * the failure, so every place that names a run's result goes through
 * {@link runResult}: a success with failed steps is "Finished with errors".
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { RunResult, RunStatus, StepStatus } from "./schemas";

/** The word for each result, for every list, badge and filter. */
export const RUN_RESULT_LABELS: Readonly<Record<RunResult, string>> = {
  pending: "Starting",
  running: "Running",
  waiting: "Waiting",
  success: "Succeeded",
  finished_with_errors: "Finished with errors",
  failed: "Failed",
  cancelled: "Canceled",
  skipped: "Skipped",
};

const RESULT_KIND: Readonly<Record<RunResult, StatusOrNeutral>> = {
  success: "up",
  finished_with_errors: "degraded",
  failed: "down",
  waiting: "paused",
  pending: "neutral",
  running: "neutral",
  cancelled: "neutral",
  skipped: "neutral",
};

/** What a run's result depends on. Both parts are required on purpose. */
export interface RunOutcome {
  status: RunStatus;
  /** Steps that failed, also when the run went on after them. */
  failedSteps: number;
}

export function runResult({ status, failedSteps }: RunOutcome): RunResult {
  return status === "success" && failedSteps > 0 ? "finished_with_errors" : status;
}

/** The status glyph of a run's result; a word without a glyph is neutral. */
export function runResultToKind(outcome: RunOutcome): StatusOrNeutral {
  return RESULT_KIND[runResult(outcome)];
}

/** The engine's fixed message for a condition step that ended the run on purpose. */
export const CONDITION_GATE_MESSAGE = "condition gate failed";

/** Steps that only hold other steps. They repeat a failure from inside. */
export const CONTAINER_STEP_KINDS = ["choose", "parallel", "repeat", "sequence"] as const;

const CONTAINERS: ReadonlySet<string> = new Set(CONTAINER_STEP_KINDS);
const isContainer = (kind: string) => CONTAINERS.has(kind);

/**
 * The steps that really failed: not a condition that ended the run on purpose,
 * and not a group of steps that only repeats what happened inside it. A step
 * that failed in several rounds of a loop counts once.
 */
export function failedRunSteps<
  TStep extends { actionPath: string; actionKind: string; status: StepStatus; errorMessage?: string },
>(steps: readonly TStep[]): TStep[] {
  const seen = new Set<string>();
  return steps.filter((step) => {
    if (step.status !== "failed" || step.errorMessage === CONDITION_GATE_MESSAGE) return false;
    if (seen.has(step.actionPath)) return false;
    if (
      isContainer(step.actionKind) &&
      steps.some((other) => other.actionPath.startsWith(`${step.actionPath}.`))
    ) {
      return false;
    }
    seen.add(step.actionPath);
    return true;
  });
}
