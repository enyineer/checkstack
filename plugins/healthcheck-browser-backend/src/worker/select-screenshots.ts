import type { Screenshot, ScreenshotOmission, StepResult, WorkerJob } from "../protocol";
import { formatLimit } from "./capture";

/**
 * Pick which screenshots go into the final event, within the byte and count
 * budget. Nothing is dropped silently: a wanted screenshot that is missing
 * (it could not be taken, or does not fit the budget) comes back in `omitted`
 * with the reason, keyed by step id.
 */
export function selectScreenshots({
  captured,
  omissions,
  results,
  mode,
  maxBytesTotal,
  maxCount,
  explicit,
}: {
  captured: Map<string, Screenshot>;
  /** Why a step has no captured screenshot. */
  omissions: Map<string, ScreenshotOmission>;
  results: StepResult[];
  mode: WorkerJob["options"]["screenshots"]["mode"];
  maxBytesTotal: number;
  maxCount: number;
  explicit: Set<string>;
}): { screenshots: Screenshot[]; omitted: Map<string, ScreenshotOmission> } {
  const omitted = new Map<string, ScreenshotOmission>();
  if (mode === "off") return { screenshots: [], omitted };
  const known = (id: string) => captured.has(id) || omissions.has(id);
  const failed = results.find((result) => result.status === "failed");
  const last = results.toReversed().find((result) => known(result.id));
  const wanted: string[] = [];
  const add = (id: string | undefined) => {
    if (id !== undefined && known(id) && !wanted.includes(id)) wanted.push(id);
  };
  // Priority: what failed, the explicit screenshot steps, the last page, the rest.
  add(failed?.id);
  for (const id of explicit) add(id);
  add(last?.id);
  if (mode === "all" || failed !== undefined) {
    for (const result of results) add(result.id);
  }
  const chosen: Screenshot[] = [];
  let used = 0;
  for (const id of wanted) {
    const shot = captured.get(id);
    if (shot === undefined) {
      omitted.set(id, omissions.get(id)!);
      continue;
    }
    if (chosen.length >= maxCount) {
      omitted.set(id, {
        reason: "over-run-budget",
        message: `a run keeps at most ${maxCount} screenshots`,
      });
      continue;
    }
    if (used + shot.byteLength > maxBytesTotal) {
      omitted.set(id, {
        reason: "over-run-budget",
        message: `the run's screenshots already use the ${formatLimit({ bytes: maxBytesTotal })} budget`,
      });
      continue;
    }
    used += shot.byteLength;
    chosen.push(shot);
  }
  // Keep the flow order, not the priority order.
  const order = new Map(results.map((result, index) => [result.id, index]));
  return {
    screenshots: chosen.toSorted((a, b) => (order.get(a.stepId) ?? 0) - (order.get(b.stepId) ?? 0)),
    omitted,
  };
}
