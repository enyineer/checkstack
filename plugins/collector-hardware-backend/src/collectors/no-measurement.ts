import type { HealthCheckRunForAggregation } from "@checkstack/healthcheck-backend-api";
import { collectorErrorOf } from "@checkstack/healthcheck-common";
import type { SshResult } from "@checkstack/healthcheck-ssh-common";

const MAX_DETAIL_CHARS = 300;

/**
 * The collector error for a command whose output holds no measurement (a path
 * that is gone, a tool the host does not have). Zeros would read as an idle
 * host and pass every "less than" rule. The exit code alone does not decide:
 * a command can complain about one thing and still print the numbers asked for.
 */
export function noMeasurementError({
  what,
  command,
  result,
}: {
  what: string;
  command: string;
  result: SshResult;
}): string {
  const detail = (result.stderr.trim() || result.stdout.trim()).slice(0, MAX_DETAIL_CHARS);
  return (
    `Could not read the ${what}: "${command}" ended with exit code ${result.exitCode}` +
    (detail ? ` (${detail})` : " and printed no usable output")
  );
}

/**
 * The values of a run that measured something. A failed run stores zeros next
 * to its error, and those must not pull an average down.
 */
export function measuredResult<TResult>({
  metadata,
}: HealthCheckRunForAggregation<TResult>): TResult | undefined {
  return collectorErrorOf(metadata) === undefined ? metadata : undefined;
}
