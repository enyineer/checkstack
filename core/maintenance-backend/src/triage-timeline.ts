import {
  maintenanceAccess,
  type MaintenanceWithSystems,
} from "@checkstack/maintenance-common";
import type {
  TriageTimeline,
  TriageTimelineBucket,
  TriageTimelineProvider,
  TriageTimelineWindow,
} from "@checkstack/triage-backend-api";

/** A scheduled window starting within this horizon shows as "Maintenance in 2 h". */
export const MAINTENANCE_LOOKAHEAD_MS = 24 * 60 * 60 * 1000;

/**
 * PURE: maintenance strips for the wall. A bucket overlapping a (non-cancelled)
 * window is `maintenance`, every other bucket unknown (`null`), so the
 * health-check strip shows through. The soonest scheduled start within
 * {@link MAINTENANCE_LOOKAHEAD_MS} becomes `nextMaintenanceAt`.
 */
export function deriveMaintenanceTimelines({
  maintenancesBySystem,
  window,
  now,
}: {
  maintenancesBySystem: Record<string, readonly MaintenanceWithSystems[]>;
  window: TriageTimelineWindow;
  now: Date;
}): Record<string, TriageTimeline> {
  const fromMs = window.from.getTime();
  const bucketMs = (window.to.getTime() - fromMs) / window.buckets;
  const out: Record<string, TriageTimeline> = {};
  for (const [systemId, maintenances] of Object.entries(maintenancesBySystem)) {
    const buckets: TriageTimelineBucket[] = Array.from(
      { length: window.buckets },
      () => ({ status: null }),
    );
    let nextMaintenanceAt: string | null = null;
    let maintenanceEndsAt: string | null = null;
    for (const maintenance of maintenances) {
      if (maintenance.status === "cancelled") continue;
      const startMs = maintenance.startAt.getTime();
      const endMs = maintenance.endAt.getTime();
      for (let index = 0; index < window.buckets; index++) {
        const bucketStart = fromMs + index * bucketMs;
        const bucketEnd = bucketStart + bucketMs;
        if (startMs < bucketEnd && endMs > bucketStart) {
          // The hatch explains a dip other providers (health checks) report.
          buckets[index] = {
            status: "maintenance",
            label: maintenance.title,
            explains: true,
          };
        }
      }
      if (
        maintenance.status === "in_progress" &&
        startMs <= now.getTime() &&
        endMs > now.getTime()
      ) {
        const iso = maintenance.endAt.toISOString();
        if (!maintenanceEndsAt || iso < maintenanceEndsAt) maintenanceEndsAt = iso;
      }
      if (
        maintenance.status === "scheduled" &&
        startMs > now.getTime() &&
        startMs <= now.getTime() + MAINTENANCE_LOOKAHEAD_MS
      ) {
        const iso = maintenance.startAt.toISOString();
        if (!nextMaintenanceAt || iso < nextMaintenanceAt) nextMaintenanceAt = iso;
      }
    }
    out[systemId] = { buckets, nextMaintenanceAt, maintenanceEndsAt };
  }
  return out;
}

/** The windows read the wall needs (the same shared-table read as the RPC). */
export interface MaintenanceWindowReader {
  getMaintenanceWindowsForRange(args: {
    systemIds: string[];
    from: Date;
    to: Date;
  }): Promise<Record<string, MaintenanceWithSystems[]>>;
}

/**
 * Maintenance's strip on the wall screen (hatched buckets, "Maintenance in
 * 2 h"). Gated by triage like `getMaintenanceWindowsForRange`: the global
 * `maintenance.read` rule, or a read grant on the catalog system.
 */
export function createMaintenanceTimelineProvider({
  service,
}: {
  service: MaintenanceWindowReader;
}): TriageTimelineProvider {
  return {
    sourceId: "maintenance.timeline",
    title: "Maintenance windows",
    accessRule: maintenanceAccess.maintenance.read,
    resourceType: "catalog.system",
    readTimelines: async ({ systemIds, window, now }) =>
      deriveMaintenanceTimelines({
        maintenancesBySystem: await service.getMaintenanceWindowsForRange({
          systemIds,
          from: window.from,
          to: new Date(
            Math.max(window.to.getTime(), now.getTime() + MAINTENANCE_LOOKAHEAD_MS),
          ),
        }),
        window,
        now,
      }),
  };
}
