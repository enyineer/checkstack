/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { DeliveryAttemptStatus, SubjectStatus } from "./schemas";

const DELIVERY_ATTEMPT_KIND: Readonly<Record<DeliveryAttemptStatus, StatusOrNeutral>> = {
  success: "up",
  failure: "down",
};

/**
 * A notification delivery attempt's outcome.
 */
export function deliveryAttemptToKind({ status }: { status: DeliveryAttemptStatus }): StatusOrNeutral {
  return DELIVERY_ATTEMPT_KIND[status];
}

const SUBJECT_STATUS_KIND: Readonly<Record<SubjectStatus, StatusOrNeutral>> = {
  healthy: "up",
  degraded: "degraded",
  unhealthy: "down",
  unknown: "nodata",
};

/**
 * The health status a notification is about.
 */
export function subjectStatusToKind({ status }: { status: SubjectStatus }): StatusOrNeutral {
  return SUBJECT_STATUS_KIND[status];
}
