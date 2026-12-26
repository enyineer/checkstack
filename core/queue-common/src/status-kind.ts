/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { JobStateDto } from "./schemas";

const JOB_STATE_KIND: Readonly<Record<JobStateDto, StatusOrNeutral>> = {
  completed: "up",
  failed: "down",
  active: "neutral",
  scheduled: "neutral",
  waiting: "neutral",
  pending: "neutral",
  delayed: "neutral",
};

/**
 * A queue job's state.
 */
export function jobStateToKind({ state }: { state: JobStateDto }): StatusOrNeutral {
  return JOB_STATE_KIND[state];
}
