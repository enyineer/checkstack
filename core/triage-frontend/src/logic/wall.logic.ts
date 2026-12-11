import { STATUS_WORD, type StatusKind } from "@checkstack/common";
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

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Compact duration: "under 1 min", "34 min", "2 h", "3 d". */
export function formatWallDuration({ ms }: { ms: number }): string {
  if (ms < MINUTE_MS) return "under 1 min";
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min`;
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h`;
  return `${Math.floor(ms / DAY_MS)} d`;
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
  if (tile.since && tile.status !== "up") {
    const ms = Math.max(0, now.getTime() - new Date(tile.since).getTime());
    parts.push(`${word} ${formatWallDuration({ ms })}`);
  } else {
    parts.push(word);
  }
  if (tile.incidentReference) parts.push(tile.incidentReference);
  if (tile.viaName) {
    parts.push(`via ${tile.viaName}`);
  } else if (tile.issueCount > 1 && !tile.incidentReference) {
    parts.push(`${tile.issueCount} problems`);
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

/** KPI cells in display order (only kinds worth a number on a wall). */
export function wallKpiCells({
  kpis,
}: {
  kpis: WallSnapshot["kpis"];
}): Array<{ status: StatusKind; label: string; value: number }> {
  const cells: Array<{ status: StatusKind; label: string; value: number }> = [
    { status: "down", label: "Down", value: kpis.down },
    { status: "degraded", label: "Degraded", value: kpis.degraded },
    { status: "up", label: "Up", value: kpis.up },
  ];
  if (kpis.maintenance > 0) {
    cells.push({ status: "maintenance", label: "Maintenance", value: kpis.maintenance });
  }
  if (kpis.nodata > 0) {
    cells.push({ status: "nodata", label: "No data", value: kpis.nodata });
  }
  return cells;
}
