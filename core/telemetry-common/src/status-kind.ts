/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { TelemetrySpanStatusCode } from "./records";

const SPAN_STATUS_KIND: Readonly<Record<TelemetrySpanStatusCode, StatusOrNeutral>> = {
  error: "down",
  ok: "up",
  unset: "neutral",
};

/**
 * A span's status code.
 */
export function spanStatusToKind({ status }: { status: TelemetrySpanStatusCode }): StatusOrNeutral {
  return SPAN_STATUS_KIND[status];
}
