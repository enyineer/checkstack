/**
 * What a run belongs to, in words: the system's and the check's NAME, never
 * their ids (final UX critique H2: the Runs list showed raw UUIDs). The check
 * name comes with the run (`getDetailedHistory` names it); the system name from
 * the catalog. See `run-subjects.logic.test.ts`.
 */

import { RESULT_VERDICT_WORD, type ResultVerdict } from "@checkstack/common";

/** Shown for a system the catalog does not return (deleted, or not readable). */
export const UNKNOWN_SYSTEM_LABEL = "Unknown system";
/** Shown for a run whose check was deleted. */
export const DELETED_CHECK_LABEL = "Deleted health check";

export interface RunSubjectLabels {
  system: string;
  check: string;
}

export function runSubjectLabels({
  run,
  systemNames,
}: {
  run: { systemId: string; configurationName?: string };
  systemNames: ReadonlyMap<string, string>;
}): RunSubjectLabels {
  return {
    system: systemNames.get(run.systemId) ?? UNKNOWN_SYSTEM_LABEL,
    check: run.configurationName ?? DELETED_CHECK_LABEL,
  };
}

/** The run history page's title and subtitle ("Checkout API" / "on Shop"). */
export function runHistoryHeading({
  checkName,
  systemName,
}: {
  checkName: string | undefined;
  systemName: string | undefined;
}): { title: string; subtitle: string } {
  return {
    // "Runs of <check>", not "<check> runs": a check named "Player runs"
    // read "Player runs runs".
    title: checkName ? `Runs of ${checkName}` : "Health check runs",
    subtitle: systemName ? `Every run of this health check on ${systemName}` : "Every run of this health check on one system",
  };
}

/**
 * One run by name: "Checkout API health, failed 14:05". `at` is its time in the
 * reader's format.
 */
export function runTitle({
  checkName,
  verdict,
  at,
}: {
  checkName: string | undefined;
  verdict: ResultVerdict;
  at: string;
}): string {
  const word = RESULT_VERDICT_WORD[verdict];
  return `${checkName ?? "Health check run"}, ${word.charAt(0).toLowerCase()}${word.slice(1)} ${at}`;
}
