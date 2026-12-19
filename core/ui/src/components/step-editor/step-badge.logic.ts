import { formatDuration, type StatusOrNeutral } from "@checkstack/common";

/** How a step did in the last run. `notRun` = never run, or edited since. */
export type StepRunStatus = "passed" | "failed" | "skipped" | "running" | "notRun";

/**
 * A step's run time via the shared {@link formatDuration}: "142 ms", "1.4 s",
 * "12 seconds", "2 min 5 s". Negative and non-finite values read as 0.
 */
export function formatStepDuration({ ms }: { ms: number }): string {
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  return formatDuration({ ms: safe, fractional: safe < 10_000 });
}

const STATUS_WORD: Record<StepRunStatus, string> = {
  passed: "Passed",
  failed: "Failed",
  skipped: "Skipped",
  running: "Running",
  notRun: "Not run",
};

const STATUS_KIND: Record<StepRunStatus, StatusOrNeutral> = {
  passed: "up",
  failed: "down",
  skipped: "paused",
  running: "neutral",
  notRun: "nodata",
};

export interface StepBadgeDescription {
  status: StatusOrNeutral;
  /** The visible parts, in order: ["Passed", "142 ms", "3 variables"]. */
  parts: string[];
  /** One sentence for assistive tech. */
  accessibleLabel: string;
}

/**
 * What a step badge shows for the last run: the status word, the duration
 * (only when the step ran) and the number of extracted variables (only when
 * there are any).
 */
export function describeStepBadge({
  status,
  durationMs,
  variableCount,
}: {
  status: StepRunStatus;
  durationMs?: number;
  variableCount?: number;
}): StepBadgeDescription {
  const ran = status === "passed" || status === "failed";
  const duration =
    ran && durationMs !== undefined ? formatStepDuration({ ms: durationMs }) : undefined;
  const variables =
    variableCount !== undefined && variableCount > 0
      ? `${variableCount} ${variableCount === 1 ? "variable" : "variables"}`
      : undefined;
  const parts = [STATUS_WORD[status], duration, variables].filter(
    (part): part is string => part !== undefined,
  );
  return {
    status: STATUS_KIND[status],
    parts,
    accessibleLabel: `Last run: ${parts.join(", ").toLowerCase()}`,
  };
}
