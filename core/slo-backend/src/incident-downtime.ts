import { systemIdsOfIncidentEvent } from "@checkstack/incident-common";
import type { SloEngine } from "./slo-engine";

/**
 * What every incident lifecycle event does to the SLOs: reconcile each system
 * the event is about, including one the incident just stopped affecting (its
 * forced downtime ends with the link).
 */
export function createIncidentDowntimeListener({
  engine,
}: {
  engine: Pick<SloEngine, "reconcileIncidentDowntime">;
}) {
  return async (
    payload: Parameters<typeof systemIdsOfIncidentEvent>[0],
  ): Promise<void> => {
    for (const systemId of systemIdsOfIncidentEvent(payload)) {
      await engine.reconcileIncidentDowntime({ systemId });
    }
  };
}
