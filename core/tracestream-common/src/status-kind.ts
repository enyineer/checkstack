/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { ImportantEventType } from "./schemas";

const TRACE_EVENT_KIND: Readonly<Record<ImportantEventType, StatusOrNeutral>> = {
  error_spike: "degraded",
  rate_limited: "degraded",
  span_cap_exceeded: "degraded",
  span_bytes_exceeded: "degraded",
  service_cap_exceeded: "degraded",
  operation_cap_exceeded: "degraded",
  silence: "nodata",
  silence_recovered: "up",
};

/**
 * A trace stream's important event.
 */
export function traceEventToKind({ type }: { type: ImportantEventType }): StatusOrNeutral {
  return TRACE_EVENT_KIND[type];
}
