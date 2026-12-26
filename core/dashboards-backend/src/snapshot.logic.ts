import { createHash } from "node:crypto";
import {
  WALL_MAX_LOG_ENTRIES,
  WALL_MAX_POINTS_PER_SERIES,
  WALL_MAX_SERIES_PER_FRAME,
  WALL_MAX_TABLE_ROWS,
  WALL_MAX_TEXT_CHARS,
  mergePoints,
  type DataFrame,
  type Panel,
  type TimeSeries,
  type WallPanelSnapshot,
  type WallQueryState,
} from "@checkstack/dashboards-common";

/**
 * Pure helpers of the dashboard wall snapshot (the server-side widget
 * snapshot contract). Everything that decides what an anonymous wall page may
 * receive lives here, so it is unit-tested without a database or an RPC.
 */

function clip(text: string): string {
  return text.length > WALL_MAX_TEXT_CHARS
    ? `${text.slice(0, WALL_MAX_TEXT_CHARS - 3)}...`
    : text;
}

/**
 * The series a wall frame keeps. The "Other" series stands for many, so it is
 * never the one that is cut.
 */
function keptSeries({ series }: { series: readonly TimeSeries[] }): TimeSeries[] {
  if (series.length <= WALL_MAX_SERIES_PER_FRAME) return [...series];
  const other = series.filter((s) => s.otherCount !== undefined);
  const own = series.filter((s) => s.otherCount === undefined);
  return [...own.slice(0, Math.max(0, WALL_MAX_SERIES_PER_FRAME - other.length)), ...other];
}

/** The frame's own notice, plus the sentence for what the wall cut. */
function withCut({
  notice,
  kept,
  total,
  things,
}: {
  notice: string | undefined;
  kept: number;
  total: number;
  things: string;
}): { notice?: string } {
  const parts = [
    ...(notice === undefined ? [] : [notice]),
    ...(kept < total ? [`This screen shows ${kept} of ${total} ${things}.`] : []),
  ];
  return parts.length === 0 ? {} : { notice: parts.join(" ") };
}

/**
 * Bound a reader's frames to the wall limits: series, points per series,
 * table rows, log entries and the length of every text. What is cut is said in
 * the frame's notice, which the panel shows under its content; merged points are
 * not a cut (totals stay exact, see `mergePoints`). A reader may return more than the
 * wall serves; this is the one place that enforces the cap.
 */
export function boundFrames({ frames }: { frames: readonly DataFrame[] }): {
  frames: DataFrame[];
  truncated: boolean;
} {
  let truncated = false;
  const bounded = frames.map((frame): DataFrame => {
    if (frame.kind === "timeseries") {
      const kept = keptSeries({ series: frame.series });
      if (kept.length < frame.series.length) truncated = true;
      return {
        kind: "timeseries",
        series: kept.map(
          (s): TimeSeries =>
            mergePoints({
              series: { ...s, name: clip(s.name) },
              max: WALL_MAX_POINTS_PER_SERIES,
            }),
        ),
        ...withCut({
          notice: frame.notice,
          kept: kept.length,
          total: frame.series.length,
          things: "series",
        }),
      };
    }
    if (frame.kind === "table") {
      const rows = frame.rows.slice(0, WALL_MAX_TABLE_ROWS);
      if (rows.length < frame.rows.length) truncated = true;
      return {
        kind: "table",
        columns: frame.columns,
        rows: rows.map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              typeof value === "string" ? clip(value) : value,
            ]),
          ),
        ),
        ...withCut({
          notice: frame.notice,
          kept: rows.length,
          total: frame.rows.length,
          things: "rows",
        }),
      };
    }
    const entries = frame.entries.slice(0, WALL_MAX_LOG_ENTRIES);
    if (entries.length < frame.entries.length) truncated = true;
    return {
      kind: "logs",
      entries: entries.map((e) => ({
        ...e,
        message: clip(e.message),
        // Attributes can carry anything an application logged: never served.
        attributes: undefined,
        omittedAttributes: undefined,
      })),
      ...withCut({
        notice: frame.notice,
        kept: entries.length,
        total: frame.entries.length,
        things: "lines",
      }),
    };
  });
  return { frames: bounded, truncated };
}

/** The JSON size of a value (bytes, UTF-8). */
export function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

/**
 * Keep the snapshot within `maxBytes`: panels are kept in layout reading order
 * (top to bottom, left to right) until the budget is spent; the data of the
 * rest is replaced by an `omitted` placeholder (never silently dropped).
 */
export function fitSnapshotsToBudget({
  snapshots,
  panels,
  maxBytes,
}: {
  snapshots: readonly WallPanelSnapshot[];
  panels: readonly Pick<Panel, "id" | "gridPos">[];
  maxBytes: number;
}): { snapshots: WallPanelSnapshot[]; truncated: boolean } {
  const order = new Map(
    [...panels]
      .toSorted((a, b) => a.gridPos.y - b.gridPos.y || a.gridPos.x - b.gridPos.x)
      .map((p, index) => [p.id, index]),
  );
  const byReading = [...snapshots].toSorted(
    (a, b) => (order.get(a.panelId) ?? 0) - (order.get(b.panelId) ?? 0),
  );
  let used = 0;
  let truncated = false;
  const fitted = new Map<string, WallPanelSnapshot>();
  for (const snapshot of byReading) {
    const size = jsonBytes(snapshot);
    if (used + size <= maxBytes) {
      used += size;
      fitted.set(snapshot.panelId, snapshot);
      continue;
    }
    truncated = true;
    fitted.set(snapshot.panelId, {
      ...snapshot,
      ...(snapshot.widget?.status === "ok"
        ? {
            widget: {
              status: "unsupported" as const,
              message: "Left out: this wall is at its size limit.",
            },
          }
        : {}),
      queries: snapshot.queries.map((q) => ({
        refId: q.refId,
        state:
          q.state.status === "ok"
            ? {
                status: "omitted",
                message: "Left out: this wall is at its size limit.",
              }
            : q.state,
      })),
    });
  }
  // Keep the caller's panel order.
  return {
    snapshots: snapshots.map((s) => fitted.get(s.panelId) ?? s),
    truncated,
  };
}

/** A panel as the anonymous page receives it: layout and options, no queries. */
export function stripPanelQueries(panel: Panel): Panel {
  return { ...panel, queries: [] };
}

/** A stable fingerprint of the creator's rules, so a changed view never reuses a cache entry. */
export function principalFingerprint({
  accessRules,
  teamIds,
  roles,
}: {
  accessRules: readonly string[];
  teamIds: readonly string[];
  roles: readonly string[];
}): string {
  const canonical = JSON.stringify([
    [...accessRules].toSorted(),
    [...teamIds].toSorted(),
    [...roles].toSorted(),
  ]);
  return createHash("sha256").update(canonical).digest("hex").slice(0, 16);
}

/**
 * Round `now` down to the cache window so concurrent reads (and every pod)
 * ask the readers for the SAME time range and share one cache entry.
 */
export function quantizeNow({ now, windowMs }: { now: Date; windowMs: number }): Date {
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

/**
 * The shared-cache key of one query's snapshot. It names the creator and a
 * fingerprint of their CURRENT rules and teams, so two links never share data
 * across different principals, and a creator whose access changed misses the
 * cache. The query is hashed (it may be long); the window is the quantized
 * range, so a new window is a new key.
 */
export function snapshotCacheKey({
  creatorId,
  fingerprint,
  dataSourceId,
  systemId,
  query,
  from,
  to,
}: {
  creatorId: string;
  fingerprint: string;
  dataSourceId: string;
  systemId: string;
  query: unknown;
  from: Date;
  to: Date;
}): string {
  const queryHash = createHash("sha256")
    .update(JSON.stringify(query))
    .digest("hex")
    .slice(0, 24);
  return [
    "wall-snapshot",
    creatorId,
    fingerprint,
    dataSourceId,
    systemId,
    queryHash,
    from.getTime(),
    to.getTime(),
  ].join(":");
}

/** The state of a query whose data source offers no snapshot reader. */
export const UNSUPPORTED_STATE: WallQueryState = {
  status: "unsupported",
  message: "Not available on wall screens.",
};

/** Why a query or widget the creator can no longer read has no data. */
export const RESTRICTED_MESSAGE =
  "Not available: the link's creator can no longer see this data.";

/** The state of a query the creator can no longer read. */
export const RESTRICTED_STATE: WallQueryState = {
  status: "restricted",
  message: RESTRICTED_MESSAGE,
};

/** Run `fn` over `items` with at most `limit` in flight, keeping input order. */
export async function mapWithConcurrency<T, R>({
  items,
  limit,
  fn,
}: {
  items: readonly T[];
  limit: number;
  fn: (item: T) => Promise<R>;
}): Promise<R[]> {
  const results = Array.from<R>({ length: items.length });
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return results;
}

/** Reject `promise` after `ms`. */
export function withTimeout<T>({
  promise,
  ms,
  message,
}: {
  promise: Promise<T>;
  ms: number;
  message: string;
}): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
