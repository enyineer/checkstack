/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { AnnouncementSeverity } from "./schemas";

const ANNOUNCEMENT_SEVERITY_KIND: Readonly<Record<AnnouncementSeverity, StatusOrNeutral>> = {
  critical: "down",
  warning: "degraded",
  info: "neutral",
};

/**
 * An announcement's severity (info is neutral, never blue).
 */
export function announcementSeverityToKind({ severity }: { severity: AnnouncementSeverity }): StatusOrNeutral {
  return ANNOUNCEMENT_SEVERITY_KIND[severity];
}

/** The word for a severity; every badge, cell and filter of an announcement uses it. */
export const ANNOUNCEMENT_SEVERITY_LABELS: Readonly<Record<AnnouncementSeverity, string>> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};
