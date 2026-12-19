/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { ImportantEventType } from "./schemas";
import type { SeverityBand } from "./severity";

const LOG_EVENT_KIND: Readonly<Record<ImportantEventType, StatusOrNeutral>> = {
  spike: "degraded",
  threshold: "degraded",
  silence: "nodata",
  silence_recovered: "up",
  new_pattern: "neutral",
};

/**
 * A log stream's important event. An error SPIKE is degraded, not down
 * (PLAN.md M15); a silent stream has no data.
 */
export function logEventToKind({ type }: { type: ImportantEventType }): StatusOrNeutral {
  return LOG_EVENT_KIND[type];
}

const LOG_SEVERITY_KIND: Readonly<Record<SeverityBand, StatusOrNeutral>> = {
  fatal: "down",
  error: "down",
  warn: "degraded",
  info: "neutral",
  debug: "neutral",
  trace: "neutral",
};

/**
 * A log severity band. Colour it only next to its level word.
 */
export function logSeverityToKind({ band }: { band: SeverityBand }): StatusOrNeutral {
  return LOG_SEVERITY_KIND[band];
}
