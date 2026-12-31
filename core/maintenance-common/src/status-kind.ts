/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { MaintenanceStatus } from "./schemas";

const MAINTENANCE_STATUS_KIND: Readonly<Record<MaintenanceStatus, StatusOrNeutral>> = {
  scheduled: "neutral",
  in_progress: "maintenance",
  completed: "neutral",
  cancelled: "neutral",
};

/**
 * A maintenance window's status: only an ACTIVE window is the
 * maintenance glyph; scheduled / completed / cancelled are words.
 */
export function maintenanceStatusToKind({ status }: { status: MaintenanceStatus }): StatusOrNeutral {
  return MAINTENANCE_STATUS_KIND[status];
}
