import {
  STATUS_WORD,
  type StatusKind,
  countLabel,
  formatDuration,
} from "@checkstack/common";
import type { WallSnapshot, WallTile } from "@checkstack/triage-common";

/**
 * Pure wall-screen presentation (04 K2): state lines, heartbeat buckets,
 * refresh and staleness. Shared by the signed-in kiosk wall and the anonymous
 * wall-link page; tested in `wall.logic.test.ts`.
 */

/** Poll interval when nothing else sets one (seconds). */
export const WALL_DEFAULT_REFRESH_SECONDS = 30;
/** The wall shows "Paused at ..." after this many missed refreshes. */
export const WALL_STALE_FACTOR = 2;


/** One-unit wall duration in the shared compact style: "<1m", "34m", "2h", "3d". */
export function formatWallDuration({ ms }: { ms: number }): string {
  return formatDuration({
    ms: Math.max(0, ms),
    style: "compact",
    smallest: "min",
    maxParts: 1,
  });
}

/**
 * The line under a tile's name, e.g. "Down 34 min · INC-208",
 * "Down 34 min · via checkout-api",
 * "Degraded 5 min · 3 problems", "Maintenance in 2 h", "Up", "No data".
 */
export function tileStateLine({
  tile,
  now,
}: {
  tile: WallTile;
  now: Date;
}): string {
  const parts: string[] = [];
  const word = STATUS_WORD[tile.status];
  const endsMs = tile.maintenanceEndsAt
    ? new Date(tile.maintenanceEndsAt).getTime() - now.getTime()
    : 0;
  if (tile.status === "maintenance" && endsMs > 0) {
    // "Maintenance 1h" read as "starts in 1h"; say it is running and when it ends.
    parts.push(`In maintenance (${formatWallDuration({ ms: endsMs })} left)`);
  } else if (tile.since && tile.status !== "up") {
    const ms = Math.max(0, now.getTime() - new Date(tile.since).getTime());
    parts.push(`${word} ${formatWallDuration({ ms })}`);
  } else {
    parts.push(word);
  }
  if (tile.incidentReference) parts.push(tile.incidentReference);
  if (tile.viaName) {
    parts.push(`via ${tile.viaName}`);
  } else if (tile.issueCount > 1 && !tile.incidentReference) {
    parts.push(countLabel({ count: tile.issueCount, singular: "problem" }));
  }
  if (tile.nextMaintenanceAt) {
    const ms = new Date(tile.nextMaintenanceAt).getTime() - now.getTime();
    if (ms > 0) parts.push(`Maintenance in ${formatWallDuration({ ms })}`);
  }
  return parts.join(" · ");
}

export interface WallHeartbeatBucket {
  status: StatusKind;
  start: Date;
  end: Date;
}

/** A tile's strip as heartbeat buckets: unknown buckets render as no data. */
export function toHeartbeatBuckets({
  heartbeat,
  window,
}: {
  heartbeat: ReadonlyArray<StatusKind | null>;
  window: WallSnapshot["window"];
}): WallHeartbeatBucket[] {
  const fromMs = new Date(window.from).getTime();
  const bucketMs =
    (new Date(window.to).getTime() - fromMs) / Math.max(1, window.buckets);
  return heartbeat.map((status, index) => ({
    status: status ?? "nodata",
    start: new Date(fromMs + index * bucketMs),
    end: new Date(fromMs + (index + 1) * bucketMs),
  }));
}

/** Refresh interval (ms) from the global scope's seconds (0 / unset = default). */
export function wallRefreshMs({
  refreshSeconds,
}: {
  refreshSeconds: number | undefined;
}): number {
  const seconds =
    refreshSeconds && refreshSeconds > 0
      ? refreshSeconds
      : WALL_DEFAULT_REFRESH_SECONDS;
  return Math.max(10, seconds) * 1000;
}

/**
 * When the last good data is older than {@link WALL_STALE_FACTOR} refreshes,
 * the wall says "Paused at <time>": the moment fresh data stopped.
 */
export function wallPausedAt({
  lastUpdatedAt,
  refreshMs,
  now,
}: {
  lastUpdatedAt: Date | undefined;
  refreshMs: number;
  now: Date;
}): Date | null {
  if (!lastUpdatedAt) return null;
  return now.getTime() - lastUpdatedAt.getTime() > WALL_STALE_FACTOR * refreshMs
    ? lastUpdatedAt
    : null;
}

/** True for an expired / missing session (oRPC or HTTP 401). */
export function isUnauthorizedError({ error }: { error: unknown }): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, status } = error as { code?: unknown; status?: unknown };
  return code === "UNAUTHORIZED" || status === 401;
}

/** The token a wall link carries in its URL fragment (`#<token>`). */
export function wallTokenFromHash({ hash }: { hash: string }): string | null {
  const raw = hash.replace(/^#/, "");
  let token: string;
  try {
    token = decodeURIComponent(raw).trim();
  } catch {
    token = raw.trim();
  }
  return token.length > 0 ? token : null;
}

/** One number of the wall's top row; `null` = not known, shown as a dash. */
export interface WallKpiCell {
  status: StatusKind;
  label: string;
  value: number | null;
}

/**
 * KPI cells in display order (only kinds worth a number on a wall). A zero is
 * only said when something was measured: a wall that has no answer yet, or
 * whose systems never reported, must not read as "0 down, all fine".
 */
export function wallKpiCells({
  kpis,
  known,
}: {
  kpis: WallSnapshot["kpis"];
  /** The snapshot is an answer for THIS wall, not one kept while it loads. */
  known: boolean;
}): WallKpiCell[] {
  const measured = kpis.down + kpis.degraded + kpis.up + kpis.maintenance > 0;
  const count = (value: number): number | null => (known && measured ? value : null);
  const cells: WallKpiCell[] = [
    { status: "down", label: STATUS_WORD.down, value: count(kpis.down) },
    { status: "degraded", label: STATUS_WORD.degraded, value: count(kpis.degraded) },
    { status: "up", label: STATUS_WORD.up, value: count(kpis.up) },
  ];
  if (!known) return cells;
  if (kpis.maintenance > 0) {
    cells.push({ status: "maintenance", label: "Maintenance", value: kpis.maintenance });
  }
  if (kpis.nodata > 0) {
    cells.push({ status: "nodata", label: "No data", value: kpis.nodata });
  }
  return cells;
}
