import { formatDuration } from "@checkstack/common";

/** One step of a check with its own time limit, if it has one. */
export interface TimedStep {
  /** How the person knows the step: "Sign in", "Step 2". */
  name: string;
  /** The step's own limit, in milliseconds. */
  timeMs?: number;
}

/**
 * What to say when a step may take longer than everything around it: the step
 * can then never use its time, and the check ends with a timeout that names
 * the wrong limit. A hint, never an error: such a check still runs.
 */
export function stepTimeNotes({
  steps,
  defaultStepMs,
  totalMs,
  whole = "check",
}: {
  steps: ReadonlyArray<TimedStep>;
  /** The limit of a step without its own, if the check sets one. */
  defaultStepMs?: number;
  /** The limit of the whole check (or flow), in milliseconds. */
  totalMs: number | undefined;
  whole?: "check" | "flow";
}): string[] {
  if (totalMs === undefined) return [];
  const total = `the whole ${whole} (${formatDuration({ ms: totalMs })})`;
  const notes = steps
    .filter((step) => step.timeMs !== undefined && step.timeMs > totalMs)
    .map((step) => `"${step.name}" may take longer than ${total}.`);
  if (
    defaultStepMs !== undefined &&
    defaultStepMs > totalMs &&
    steps.some((step) => step.timeMs === undefined)
  ) {
    notes.push(`A step may take ${formatDuration({ ms: defaultStepMs })}, longer than ${total}.`);
  }
  return notes;
}
