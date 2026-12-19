/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { ImportantEventType } from "./schemas";

const METRIC_EVENT_KIND: Readonly<Record<ImportantEventType, StatusOrNeutral>> = {
  scrape_failing: "down",
  series_cap: "degraded",
  silence: "nodata",
  silence_recovered: "up",
};

/**
 * A metric stream's important event. A failing scrape is DOWN (PLAN.md
 * M15): no metrics are arriving because the target cannot be read.
 */
export function metricEventToKind({ type }: { type: ImportantEventType }): StatusOrNeutral {
  return METRIC_EVENT_KIND[type];
}
