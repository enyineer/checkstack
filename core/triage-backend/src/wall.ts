import { STATUS_RANK, worstStatus, type StatusKind } from "@checkstack/common";
import {
  MAX_WALL_TILES,
  SEVERITY_RANK,
  WALL_HEARTBEAT_BUCKETS,
  resolveSystemStatus,
  WALL_WINDOW_MS,
  WallSnapshotSchema,
  type TriageIssue,
  type WallKpis,
  type WallSnapshot,
  type WallTile,
} from "@checkstack/triage-common";
import { summarize } from "./aggregate";
import type { TriageTimeline, TriageTimelineWindow } from "@checkstack/triage-backend-api";

/**
 * Pure wall-screen assembly (04 K2 / K3). No I/O: the service gathers the
 * systems in scope, their (gated or trusted) issues and the timeline strips,
 * and this module turns them into the snapshot, tested in `wall.test.ts`.
 */

/** Sorts unknown `since` values after every real timestamp. */
const NO_SINCE = "￿";

/**
 * The window the strips cover: the last 6 hours in 36 buckets, with `to`
 * rounded UP to a bucket boundary so every poll within one bucket asks the
 * same window (the heartbeat cache then serves them all).
 */
export function planWallWindow({ now }: { now: Date }): TriageTimelineWindow {
  const bucketMs = WALL_WINDOW_MS / WALL_HEARTBEAT_BUCKETS;
  const to = Math.ceil(now.getTime() / bucketMs) * bucketMs;
  return {
    from: new Date(to - WALL_WINDOW_MS),
    to: new Date(to),
    buckets: WALL_HEARTBEAT_BUCKETS,
  };
}

/**
 * Merge several providers' strips for one system: a bucket a provider flags
 * `explains` wins (a maintenance window's hatch explains a dip other providers
 * report), otherwise the worst status; `null` when no provider knows the bucket.
 * The earliest next maintenance wins.
 */
export function mergeTimelines({
  buckets,
  timelines,
}: {
  buckets: number;
  timelines: readonly (TriageTimeline | undefined)[];
}): {
  heartbeat: Array<StatusKind | null>;
  nextMaintenanceAt: string | null;
  maintenanceEndsAt: string | null;
} {
  const heartbeat: Array<StatusKind | null> = [];
  for (let index = 0; index < buckets; index++) {
    const statuses: StatusKind[] = [];
    let explained: StatusKind | null = null;
    for (const timeline of timelines) {
      const bucket = timeline?.buckets[index];
      if (!bucket?.status) continue;
      statuses.push(bucket.status);
      if (bucket.explains && explained === null) explained = bucket.status;
    }
    heartbeat.push(explained ?? worstStatus({ statuses }) ?? null);
  }
  let nextMaintenanceAt: string | null = null;
  for (const timeline of timelines) {
    const next = timeline?.nextMaintenanceAt ?? null;
    if (next && (!nextMaintenanceAt || next < nextMaintenanceAt)) {
      nextMaintenanceAt = next;
    }
  }
  // The window in progress that ends first.
  let maintenanceEndsAt: string | null = null;
  for (const timeline of timelines) {
    const ends = timeline?.maintenanceEndsAt ?? null;
    if (ends && (!maintenanceEndsAt || ends < maintenanceEndsAt)) maintenanceEndsAt = ends;
  }
  return { heartbeat, nextMaintenanceAt, maintenanceEndsAt };
}

/** The status a tile shows from its issues alone (before the strip is known). */
export function issueStatusOf({
  issues,
}: {
  issues: readonly TriageIssue[];
}): StatusKind | null {
  if (issues.length === 0) return null;
  return summarize({ issues }).status;
}

/**
 * A system whose ONLY issues name an upstream cause (`causedBySystemId`) is
 * down "via" its upstream: the first cause (sorted) names it.
 */
export function viaSystemIdOf({
  issues,
}: {
  issues: readonly TriageIssue[];
}): string | null {
  if (issues.length === 0) return null;
  if (!issues.every((i) => i.causedBySystemId)) {
    return null;
  }
  const causes = [...new Set(issues.map((i) => i.causedBySystemId ?? ""))];
  return causes.toSorted()[0] ?? null;
}

/**
 * The reference a tile names (an incident's `INC-208`): the most severe
 * issue's that carries one, the oldest first among equals. `null` when none.
 */
export function incidentReferenceOf({
  issues,
}: {
  issues: readonly TriageIssue[];
}): string | null {
  const incidents = issues.filter(
    (i) => i.reference !== undefined,
  );
  if (incidents.length === 0) return null;
  const [first] = incidents.toSorted(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] ||
      (a.since ?? NO_SINCE).localeCompare(b.since ?? NO_SINCE) ||
      (a.reference ?? "").localeCompare(b.reference ?? ""),
  );
  return first.reference ?? null;
}

/** Tile order: worst status first, then the oldest problem, then name. */
export function compareTiles(a: WallTile, b: WallTile): number {
  return (
    STATUS_RANK[b.status] - STATUS_RANK[a.status] ||
    (a.since ?? NO_SINCE).localeCompare(b.since ?? NO_SINCE) ||
    a.name.localeCompare(b.name) ||
    a.key.localeCompare(b.key)
  );
}

/**
 * Pick which systems become tiles when more are in scope than a wall shows:
 * systems with a problem first (worst first), then the rest by id, so a large
 * "All" scope never hides an outage behind healthy systems.
 */
export function selectWallSystems({
  systemIds,
  issuesBySystem,
  limit = MAX_WALL_TILES,
}: {
  systemIds: readonly string[];
  issuesBySystem: ReadonlyMap<string, readonly TriageIssue[]>;
  limit?: number;
}): { systemIds: string[]; truncated: boolean } {
  const unique = [...new Set(systemIds)];
  const rankOf = (id: string): number => {
    const status = issueStatusOf({ issues: issuesBySystem.get(id) ?? [] });
    return status ? STATUS_RANK[status] : 0;
  };
  const ordered = unique.toSorted(
    (a, b) => rankOf(b) - rankOf(a) || a.localeCompare(b),
  );
  return {
    systemIds: ordered.slice(0, limit),
    truncated: ordered.length > limit,
  };
}

export function countKpis({ tiles }: { tiles: readonly WallTile[] }): WallKpis {
  const kpis: WallKpis = { down: 0, degraded: 0, maintenance: 0, up: 0, nodata: 0 };
  for (const tile of tiles) {
    switch (tile.status) {
      case "down": {
        kpis.down++;
        break;
      }
      case "degraded": {
        kpis.degraded++;
        break;
      }
      case "maintenance": {
        kpis.maintenance++;
        break;
      }
      case "nodata":
      case "paused": {
        kpis.nodata++;
        break;
      }
      default: {
        kpis.up++;
      }
    }
  }
  return kpis;
}

export interface WallSystemFacts {
  systemId: string;
  name: string;
  /** The system's issues, already gated and environment-filtered. */
  issues: readonly TriageIssue[];
  /** One strip per provider (missing when the provider knows nothing). */
  timelines: readonly (TriageTimeline | undefined)[];
}

/**
 * Build the snapshot. `revealIds` puts the system id into each tile's key (a
 * signed-in wall); otherwise keys are opaque positions (the anonymous wall).
 * The result is parsed through {@link WallSnapshotSchema}, which STRIPS any
 * field outside the public-safe allow-list.
 */
export function buildWallSnapshot({
  title,
  systems,
  window,
  now,
  revealIds,
  truncated,
  incomplete,
}: {
  title: string;
  systems: readonly WallSystemFacts[];
  window: TriageTimelineWindow;
  now: Date;
  revealIds: boolean;
  truncated: boolean;
  incomplete: boolean;
}): WallSnapshot {
  const nameById = new Map(systems.map((s) => [s.systemId, s.name]));
  const tiles = systems.map((system, index): WallTile => {
    const { heartbeat, nextMaintenanceAt, maintenanceEndsAt } = mergeTimelines({
      buckets: window.buckets,
      timelines: system.timelines,
    });
    const fromIssues = issueStatusOf({ issues: system.issues });
    const hasData = heartbeat.some((b) => b !== null);
    // One status model (`resolveSystemStatus`): the issue verdict, else what
    // the strip measured (a system with runs and no problem is up).
    const status: StatusKind = resolveSystemStatus({
      issueStatus: fromIssues,
      healthStatus: hasData || system.issues.length > 0 ? "up" : "nodata",
    });
    const viaId = viaSystemIdOf({ issues: system.issues });
    return {
      key: revealIds ? system.systemId : `t${index + 1}`,
      name: system.name,
      status,
      since:
        system.issues.length > 0 ? summarize({ issues: system.issues }).since : null,
      issueCount: system.issues.length,
      incidentReference: incidentReferenceOf({ issues: system.issues }),
      // Only name an upstream the wall itself shows (never leak another name).
      viaName: viaId ? (nameById.get(viaId) ?? null) : null,
      nextMaintenanceAt,
      maintenanceEndsAt,
      heartbeat,
    };
  });
  const sorted = tiles.toSorted(compareTiles);
  return WallSnapshotSchema.parse({
    title,
    generatedAt: now.toISOString(),
    window: {
      from: window.from.toISOString(),
      to: window.to.toISOString(),
      buckets: window.buckets,
    },
    kpis: countKpis({ tiles: sorted }),
    tiles: sorted,
    truncated,
    incomplete,
  });
}
