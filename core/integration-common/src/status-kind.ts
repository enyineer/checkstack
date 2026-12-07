/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { DeliveryStatus } from "./schemas";

const DELIVERY_STATUS_KIND: Readonly<Record<DeliveryStatus, StatusOrNeutral>> = {
  success: "up",
  failed: "down",
  retrying: "degraded",
  pending: "neutral",
};

/**
 * An integration delivery's status.
 */
export function deliveryStatusToKind({ status }: { status: DeliveryStatus }): StatusOrNeutral {
  return DELIVERY_STATUS_KIND[status];
}
