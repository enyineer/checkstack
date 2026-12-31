/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusOrNeutral } from "@checkstack/common";
import type { InstallEventStatus } from "./schemas";

const INSTALL_EVENT_STATUS_KIND: Readonly<Record<InstallEventStatus, StatusOrNeutral>> = {
  succeeded: "up",
  failed: "down",
  started: "neutral",
};

/**
 * A plugin install event's status.
 */
export function installEventStatusToKind({ status }: { status: InstallEventStatus }): StatusOrNeutral {
  return INSTALL_EVENT_STATUS_KIND[status];
}
