import { entityKind } from "@checkstack/common";
import { parseHealthEntityId } from "./health-entity-id";

/** Entity kind id for the aggregated health (system rollup + per-environment). */
export const HEALTH_ENTITY_KIND = entityKind("health");

/**
 * Read `status` off a serialized entity-state record (the change payload's
 * `prev` / `next` are plain JSON records, not the typed state).
 */
function readStatus(state: Record<string, unknown> | null): string | null {
  if (state === null) return null;
  const status = state["status"];
  return typeof status === "string" ? status : null;
}

/** Whether a health status is an outage. `unknown` (nothing measured) is not. */
export function isDownHealthStatus(status: string): boolean {
  return status === "degraded" || status === "unhealthy";
}

/**
 * Classify a `health` entity change for cross-plugin consumers (slo,
 * dependency). A system is DOWN while its status is `degraded` or `unhealthy`.
 * `unknown` means nothing measures it, which is not an outage.
 *
 * - `degraded`: the system went down (it was `healthy` or `unknown`).
 * - `recovered`: the system is no longer down: it became `healthy`, or
 *   nothing measures it any more (its only failing check was paused or
 *   removed), so an outage must not keep counting.
 *
 * Create / tombstone produce neither (no prior aggregate transition).
 */
export interface HealthChangeClassification {
  systemId: string;
  /**
   * The environment portion of the entity id (Phase 3b). `null` for the
   * system rollup change; the env id for a per-environment change. Cross-plugin
   * consumers that only care about the system (SLO / dependency) can ignore it.
   */
  environmentId: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  degraded: boolean;
  recovered: boolean;
}

export function classifyHealthChange(changed: {
  id: string;
  prev: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
}): HealthChangeClassification {
  const { systemId, environmentId } = parseHealthEntityId(changed.id);
  const previousStatus = readStatus(changed.prev);
  const newStatus = readStatus(changed.next);
  const bothPresent = previousStatus !== null && newStatus !== null;
  const degraded = bothPresent && !isDownHealthStatus(previousStatus) && isDownHealthStatus(newStatus);
  const recovered =
    bothPresent &&
    !isDownHealthStatus(newStatus) &&
    // The first healthy result of an unmeasured system counts too: it ends
    // whatever was opened while its health was not known.
    (isDownHealthStatus(previousStatus) ||
      (previousStatus !== "healthy" && newStatus === "healthy"));
  return {
    systemId,
    environmentId,
    previousStatus,
    newStatus,
    degraded,
    recovered,
  };
}
