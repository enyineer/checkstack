import React, { useMemo } from "react";
import type { WallSnapshot, WallTile } from "@checkstack/triage-common";
import { countLabel } from "@checkstack/common";
import {
  HeartbeatStrip,
  KpiValue,
  NO_VALUE,
  Panel,
  StatusGlyph,
  cn,
  formatRelativeTime,
  useNow,
  formatClockTime,
} from "@checkstack/ui";
import {
  tileStateLine,
  toHeartbeatBuckets,
  wallKpiCells,
} from "../logic/wall.logic";

/** Up to this many systems get wide tiles. */
const ROOMY_TILES_MAX = 16;

/** Short enough that the minute never looks late. */
const CLOCK_TICK_MS = 5000;

/** The wall's clock: hours and minutes, so nothing on the wall moves each second. */
export const WallClock: React.FC = () => {
  const now = useNow({ intervalMs: CLOCK_TICK_MS });
  return (
    <time
      dateTime={now.toISOString()}
      className="text-wall font-bold leading-none numeric text-foreground"
    >
      {formatClockTime({ value: now })}
    </time>
  );
};

/** "Updated 5 min ago", or "Paused at 14:22" once fresh data stopped. */
export const WallFreshness: React.FC<{
  lastUpdatedAt: Date | undefined;
  pausedAt: Date | null;
  /**
   * What did not load, as the wall calls it ("Some panels could not be
   * loaded"). Undefined when everything did.
   */
  missing: string | undefined;
  /** Only what is wrong: the frame around the wall already says how fresh it is. */
  problemsOnly?: boolean;
}> = ({ lastUpdatedAt, pausedAt, missing, problemsOnly = false }) => {
  const now = useNow({ intervalMs: 15_000 });
  if (problemsOnly && !pausedAt) {
    return missing ? (
      <p className="text-sm text-status-degraded-text" role="status">
        {missing}
      </p>
    ) : null;
  }
  return (
    <p
      className={cn(
        "text-sm",
        pausedAt ? "text-status-degraded-text" : "text-muted-foreground",
      )}
      role="status"
    >
      {pausedAt
        ? `Paused at ${formatClockTime({ value: pausedAt })}: no fresh data`
        : lastUpdatedAt
          ? `Updated ${formatRelativeTime(lastUpdatedAt, { now })}`
          : "Loading"}
      {missing && ` · ${missing}`}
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
    <Panel
      as="li"
      className={cn(
        "flex min-w-0 flex-col gap-2",
        tile.status === "down" && "border-status-down",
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
    </Panel>
  );
};

/**
 * The wall screen (R3Wall): header with the scope and a big clock (unless the
 * frame around it brings one), a KPI row (down / degraded / up, plus
 * maintenance and no data when present; a dash while nothing is known yet),
 * then one tile per system, worst first, each with a state line and a 6-hour
 * heartbeat strip. Static: nothing animates (the clock only re-renders text).
 * Used by the signed-in kiosk wall and the anonymous wall-link page.
 */
export const WallView: React.FC<{
  snapshot: WallSnapshot;
  /** When the snapshot was last fetched successfully. */
  lastUpdatedAt: Date | undefined;
  /** Set when fresh data stopped arriving ("Paused at 14:22"). */
  pausedAt: Date | null;
  /** The kiosk frame shows the clock and the freshness: do not repeat them. */
  framed?: boolean;
}> = ({ snapshot, lastUpdatedAt, pausedAt, framed = false }) => {
  const now = useNow({ intervalMs: 30_000 });
  const cells = wallKpiCells({
    kpis: snapshot.kpis,
    known: lastUpdatedAt !== undefined,
  });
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
            missing={snapshot.incomplete ? "Some problems may be missing" : undefined}
            problemsOnly={framed}
          />
        </div>
        {!framed && <WallClock />}
      </header>

      {/* ui-kit-allow: raw-dl the kiosk KPI row is wall-scale typography (KpiValue size wall), not a label/value fact grid */}
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {cells.map((cell) => (
          <div key={cell.status} className="flex flex-col gap-1">
            <dt className="text-sm text-muted-foreground">{cell.label}</dt>
            <dd>
              <KpiValue size="wall" value={cell.value ?? NO_VALUE} status={cell.status} />
            </dd>
          </div>
        ))}
      </dl>

      {snapshot.tiles.length === 0 ? (
        <Panel padding="lg" className="text-muted-foreground">
          No systems in this wall.
        </Panel>
      ) : (
        // Many systems get smaller tiles: nobody can scroll a TV.
        <ul
          className={cn(
            "grid gap-3",
            snapshot.tiles.length > ROOMY_TILES_MAX
              ? "grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
              : "grid-cols-[repeat(auto-fill,minmax(16rem,1fr))]",
          )}
        >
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
