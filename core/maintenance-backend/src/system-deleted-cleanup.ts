import type { MaintenanceService } from "./service";
import type { MaintenanceChange } from "./automations";

/**
 * Reaction to a catalog system being deleted: drop it from every maintenance
 * window that targeted it, then run the standard write -> invalidate -> signal
 * follow-up for each affected window so cached reads and open pages stop
 * showing the dead system.
 *
 * Extracted from `index.ts` so the behaviour is unit-tested without booting the
 * plugin. `index.ts` subscribes it to the `catalog-system` entity tombstone in
 * `work-queue` mode (the cleanup is a write that must run once per cluster).
 */
export function createSystemDeletedCleanup({
  service,
  onWindowChanged,
}: {
  service: Pick<MaintenanceService, "removeSystemAssociations">;
  /** write -> invalidate -> signal follow-up (cache + `MAINTENANCE_UPDATED`). */
  onWindowChanged: (change: MaintenanceChange) => Promise<void>;
}): (props: { systemId: string }) => Promise<void> {
  return async ({ systemId }) => {
    const maintenanceIds = await service.removeSystemAssociations(systemId);
    for (const maintenanceId of maintenanceIds) {
      await onWindowChanged({
        maintenanceId,
        systemIds: [systemId],
        action: "updated",
      });
    }
  };
}
