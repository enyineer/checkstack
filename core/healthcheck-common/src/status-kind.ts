/**
 * Porcelain status mappers for this package's domain vocabularies
 * (see `@checkstack/common` `status.ts` and the status-model docs page).
 * Pure and exhaustive: each table is typed against the domain enum, so a
 * new enum value fails to compile until it is mapped.
 */
import type { StatusKind } from "@checkstack/common";
import type { SystemHealthStatus } from "./schemas";

const HEALTH_STATUS_KIND: Readonly<Record<SystemHealthStatus, StatusKind>> = {
  healthy: "up",
  degraded: "degraded",
  unhealthy: "down",
  unknown: "nodata",
};

/**
 * A system's or check's health (or a run's status, a subset) as a
 * Porcelain status kind. The UI word for `unhealthy` is "Down"; the API
 * value is unchanged. Pass `paused` for a paused check configuration: it
 * overrides the run status in lists.
 */
export function healthStatusToKind({
  status,
  paused = false,
}: {
  status: SystemHealthStatus;
  /** A paused check configuration overrides its run status. */
  paused?: boolean;
}): StatusKind {
  if (paused) return "paused";
  return HEALTH_STATUS_KIND[status];
}
