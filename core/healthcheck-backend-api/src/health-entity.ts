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

/**
 * Classify a `health` entity change for cross-plugin consumers (slo,
 * dependency) that previously subscribed to the directional
 * `systemDegraded` / `systemHealthy` hooks. Returns the systemId plus
 * boolean transition flags, reproducing the exact emit conditions so a
 * consumer can reproduce its old behavior via `onEntityChanged`.
 *
 * - `degraded`: prev === "healthy" && next !== "healthy" (and next exists)
 * - `recovered`: next === "healthy" && prev !== "healthy" (and prev exists)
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
  const degraded =
    bothPresent && previousStatus === "healthy" && newStatus !== "healthy";
  const recovered =
    bothPresent && newStatus === "healthy" && previousStatus !== "healthy";
  return {
    systemId,
    environmentId,
    previousStatus,
    newStatus,
    degraded,
    recovered,
  };
}
