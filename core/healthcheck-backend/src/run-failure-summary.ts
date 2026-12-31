/**
 * One-line summary of why a health-check run failed, for the system page and
 * the problem's evidence: the headline the run itself shows (`explainRun`),
 * cut to one line. Reads the STORED run result, which the executor has already
 * masked (secret values replaced), so the summary carries no secret.
 */

import {
  REASON_NOT_SAVED,
  explainRun,
  transportCause,
  type EnvelopeCollectorInfo,
  type RunExplanation,
} from "@checkstack/healthcheck-common";

export const RUN_FAILURE_SUMMARY_MAX = 200;

function truncate(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ").trim();
  return oneLine.length > RUN_FAILURE_SUMMARY_MAX
    ? `${oneLine.slice(0, RUN_FAILURE_SUMMARY_MAX - 1)}…`
    : oneLine;
}

/**
 * Pure. `null` when the run saved no reason. A job that failed before the
 * check started has no items, only its own `error`.
 */
export function summarizeRunFailure({
  result,
  collectors = [],
  target,
  explanation = explainRun({ run: result, collectors, ...(target ? { target } : {}) }),
}: {
  result: Record<string, unknown> | null | undefined;
  /** The check's items by name, with their result contracts (`envelopeCollectorsFor`). */
  collectors?: ReadonlyArray<EnvelopeCollectorInfo>;
  /** Where the check connects to: "orders-db:5432". */
  target?: string;
  /** The run's explanation, when the caller already has it. */
  explanation?: RunExplanation;
}): string | null {
  if (!result) return null;
  const { headline } = explanation;
  if (headline && headline !== REASON_NOT_SAVED) {
    return truncate(transportCause({ message: headline }) ?? headline);
  }
  const error = typeof result.error === "string" ? result.error.trim() : "";
  return error ? truncate(transportCause({ message: error }) ?? error) : null;
}
