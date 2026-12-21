import React, { useMemo } from "react";
import type { WallSnapshot, WallTile } from "@checkstack/triage-common";
import { countLabel } from "@checkstack/common";
import {
  HeartbeatStrip,
  KpiValue,
  StatusGlyph,
  cn,
  formatCompactAgo,
  TightText,
  useNow,
  usePerformance,
  getDisplayIntlZone,
} from "@checkstack/ui";
import {
  tileStateLine,
  toHeartbeatBuckets,
  wallKpiCells,
} from "../logic/wall.logic";

/** Clock: second ticks normally, minute ticks on low-power devices. */
export const WallClock: React.FC = () => {
  const { isLowPower } = usePerformance();
  const now = useNow({ intervalMs: isLowPower ? 60_000 : 1000 });
  return (
    <time
      dateTime={now.toISOString()}
      className="font-mono text-wall font-bold leading-none numeric text-foreground"
    >
      <TightText
        text={now.toLocaleTimeString(undefined, {
          timeZone: getDisplayIntlZone(),
          hour: "2-digit",
          minute: "2-digit",
          ...(isLowPower ? {} : { second: "2-digit" }),
        })}
      />
    </time>
  );
};

/** "Updated 3s ago", or "Paused at 14:22" once fresh data stopped. */
export const WallFreshness: React.FC<{
  lastUpdatedAt: Date | undefined;
  pausedAt: Date | null;
  incomplete: boolean;
}> = ({ lastUpdatedAt, pausedAt, incomplete }) => {
  const now = useNow({ intervalMs: 5000 });
  return (
    <p
      className={cn(
        "text-sm",
        pausedAt ? "text-status-degraded-text" : "text-muted-foreground",
      )}
      role="status"
    >
      {pausedAt
        ? `Paused at ${pausedAt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZone: getDisplayIntlZone() })}: no fresh data`
        : lastUpdatedAt
          ? `Updated ${formatCompactAgo({ from: lastUpdatedAt, now })}`
          : "Loading"}
      {incomplete && " · some sources could not be read"}
    </p>
  );
};

const WallTileCard: React.FC<{
  tile: WallTile;
  window: WallSnapshot["window"];
  now: Date;
}> = ({ tile, window, now }) => {
  const buckets = useMemo(
    () => toHeartbeatBuckets({ heartbeat: tile.heartbeat, window }),
    [tile.heartbeat, window],
  );
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-md border bg-surface p-3",
        tile.status === "down" ? "border-status-down" : "border-border",
      )}
      data-status={tile.status}
    >
      <div className="flex min-w-0 items-center gap-2">
        <StatusGlyph status={tile.status} size={12} />
        <span className="truncate text-base font-bold text-foreground">
          {tile.name}
        </span>
      </div>
      <span className="truncate text-sm text-muted-foreground">
        {tileStateLine({ tile, now })}
      </span>
      <HeartbeatStrip
        buckets={buckets}
        height={18}
        ariaLabel={`${tile.name}, last 6 h`}
      />
    </li>
  );
};

/**
 * The wall screen (R3Wall): header with the scope and a big clock, a KPI row
 * (down / degraded / up, plus maintenance and no data when present), then
 * one tile per system, worst first, each with a state line and a 6-hour
 * heartbeat strip. Static: nothing animates (the clock only re-renders text).
 * Used by the signed-in kiosk wall and the anonymous wall-link page.
 */
export const WallView: React.FC<{
  snapshot: WallSnapshot;
  /** When the snapshot was last fetched successfully. */
  lastUpdatedAt: Date | undefined;
  /** Set when fresh data stopped arriving ("Paused at 14:22"). */
  pausedAt: Date | null;
}> = ({ snapshot, lastUpdatedAt, pausedAt }) => {
  const now = useNow({ intervalMs: 30_000 });
  const cells = wallKpiCells({ kpis: snapshot.kpis });
  return (
    <div className="flex flex-col gap-5" data-testid="wall-view">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <h1 className="truncate text-2xl font-bold text-foreground">
            {snapshot.title}
          </h1>
          <WallFreshness
            lastUpdatedAt={lastUpdatedAt}
            pausedAt={pausedAt}
            incomplete={snapshot.incomplete}
          />
        </div>
        <WallClock />
      </header>

      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {cells.map((cell) => (
          <div key={cell.status} className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{cell.label}</dt>
            <dd>
              <KpiValue size="wall" value={cell.value} status={cell.status} />
            </dd>
          </div>
        ))}
      </dl>

      {snapshot.tiles.length === 0 ? (
        <p className="rounded-md border border-border bg-surface p-4 text-muted-foreground">
          No systems in this wall.
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
          {snapshot.tiles.map((tile) => (
            <WallTileCard
              key={tile.key}
              tile={tile}
              window={snapshot.window}
              now={now}
            />
          ))}
        </ul>
      )}
      {snapshot.truncated && (
        <p className="text-sm text-muted-foreground">
          Showing the first {countLabel({ count: snapshot.tiles.length, singular: "system" })}, problems first.
        </p>
      )}
    </div>
  );
};

/** Full-screen message on the wall (session expired, link unavailable). */
export const WallMessage: React.FC<{
  title: string;
  detail: string;
  /** Optional ways forward (links), shown under the message. */
  children?: React.ReactNode;
}> = ({ title, detail, children }) => (
  <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-2 text-center">
    <p className="text-2xl font-bold text-foreground">{title}</p>
    <p className="max-w-xl text-muted-foreground">{detail}</p>
    {children}
  </div>
);
