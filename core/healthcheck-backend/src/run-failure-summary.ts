/**
 * One-line summary of why a health-check run failed, for the system hub's
 * failing list ("Assertion failed: statusCode equals 200", "connection
 * refused": the words the runs use too). Reads the STORED run result, which the executor has already
 * masked (secret values replaced), so the summary carries no secret.
 */

import { collectorErrorOf, transportCause } from "@checkstack/healthcheck-common";

export const RUN_FAILURE_SUMMARY_MAX = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function truncate(text: string): string {
  const oneLine = text.replaceAll(/\s+/g, " ");
  return oneLine.length > RUN_FAILURE_SUMMARY_MAX
    ? `${oneLine.slice(0, RUN_FAILURE_SUMMARY_MAX - 1)}…`
    : oneLine;
}

/**
 * Pure. Order of preference: the first collector's failed assertion, then the
 * first collector's transport error, then the run-level message / error.
 * Returns null when the result explains nothing.
 */
export function summarizeRunFailure({
  result,
}: {
  result: Record<string, unknown> | null | undefined;
}): string | null {
  if (!result) return null;
  const metadata = isRecord(result.metadata) ? result.metadata : undefined;
  const collectors = metadata && isRecord(metadata.collectors)
    ? Object.values(metadata.collectors).filter((entry) => isRecord(entry))
    : [];

  for (const collector of collectors) {
    const assertion = nonEmptyString(collector._assertionFailed);
    if (assertion) return truncate(`Assertion failed: ${assertion}`);
  }
  for (const collector of collectors) {
    const error = nonEmptyString(collectorErrorOf(collector));
    if (error) return truncate(transportCause({ message: error }) ?? error);
  }

  const message =
    nonEmptyString(result.error) ??
    nonEmptyString(metadata?.error) ??
    nonEmptyString(result.message);
  return message ? truncate(transportCause({ message }) ?? message) : null;
}
