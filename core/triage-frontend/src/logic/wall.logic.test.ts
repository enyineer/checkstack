import { describe, expect, it } from "bun:test";
import type { WallTile } from "@checkstack/triage-common";
import {
  WALL_DEFAULT_REFRESH_SECONDS,
  formatWallDuration,
  isUnauthorizedError,
  tileStateLine,
  toHeartbeatBuckets,
  wallKpiCells,
  wallPausedAt,
  wallRefreshMs,
  wallTokenFromHash,
} from "./wall.logic";

const NOW = new Date("2026-12-08T12:00:00Z");

const tile = (over: Partial<WallTile>): WallTile => ({
  key: "t1",
  name: "checkout-api",
  status: "up",
  since: null,
  issueCount: 0,
  viaName: null,
  incidentReference: null,
  nextMaintenanceAt: null,
  maintenanceEndsAt: null,
  heartbeat: [],
  ...over,
});

describe("formatWallDuration", () => {
  it("rounds down to the largest unit", () => {
    expect(formatWallDuration({ ms: 20_000 })).toBe("<1 min");
    expect(formatWallDuration({ ms: 34 * 60_000 + 59_000 })).toBe("34 min");
    expect(formatWallDuration({ ms: 2 * 3_600_000 + 5 })).toBe("2 h");
    expect(formatWallDuration({ ms: 3 * 86_400_000 })).toBe("3 days");
  });
});

describe("tileStateLine", () => {
  it("states status and duration, then the upstream", () => {
    expect(
      tileStateLine({
        tile: tile({
          status: "down",
          since: "2026-12-08T11:26:00Z",
          issueCount: 1,
          viaName: "checkout-api",
        }),
        now: NOW,
      }),
    ).toBe("Down 34 min · via checkout-api");
  });

  it("names the incident after the duration", () => {
    expect(
      tileStateLine({
        tile: tile({
          status: "down",
          since: "2026-12-08T11:26:00Z",
          issueCount: 2,
          incidentReference: "INC-208",
        }),
        now: NOW,
      }),
    ).toBe("Down 34 min · INC-208");
  });

  it("counts several issues when there is no upstream", () => {
    expect(
      tileStateLine({
        tile: tile({ status: "degraded", since: "2026-12-08T11:55:00Z", issueCount: 3 }),
        now: NOW,
      }),
    ).toBe("Degraded 5 min · 3 problems");
  });

  it("says a running maintenance is running and how long is left", () => {
    expect(
      tileStateLine({
        tile: tile({
          status: "maintenance",
          since: "2026-12-08T11:00:00Z",
          maintenanceEndsAt: "2026-12-08T13:00:00Z",
        }),
        now: NOW,
      }),
    ).toBe("In maintenance (1 h left)");
  });

  it("announces upcoming maintenance and plain states", () => {
    expect(
      tileStateLine({
        tile: tile({ nextMaintenanceAt: "2026-12-08T14:00:00Z" }),
        now: NOW,
      }),
    ).toBe("Up · Maintenance in 2 h");
    expect(tileStateLine({ tile: tile({ status: "nodata" }), now: NOW })).toBe("No data");
    expect(
      tileStateLine({ tile: tile({ nextMaintenanceAt: "2026-12-08T11:00:00Z" }), now: NOW }),
    ).toBe("Up");
  });
});

describe("toHeartbeatBuckets", () => {
  it("maps unknown buckets to no data and spaces the buckets over the window", () => {
    const buckets = toHeartbeatBuckets({
      heartbeat: ["up", null, "down"],
      window: { from: "2026-12-08T09:00:00Z", to: "2026-12-08T12:00:00Z", buckets: 3 },
    });
    expect(buckets.map((b) => b.status)).toEqual(["up", "nodata", "down"]);
    expect(buckets[1]?.start.toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(buckets[2]?.end.toISOString()).toBe("2026-12-08T12:00:00.000Z");
  });
});

describe("refresh and staleness", () => {
  it("uses the URL refresh, with a default and a 10 s floor", () => {
    expect(wallRefreshMs({ refreshSeconds: undefined })).toBe(
      WALL_DEFAULT_REFRESH_SECONDS * 1000,
    );
    expect(wallRefreshMs({ refreshSeconds: 0 })).toBe(WALL_DEFAULT_REFRESH_SECONDS * 1000);
    expect(wallRefreshMs({ refreshSeconds: 60 })).toBe(60_000);
    expect(wallRefreshMs({ refreshSeconds: 5 })).toBe(10_000);
  });

  it("pauses after two missed refreshes", () => {
    const last = new Date(NOW.getTime() - 61_000);
    expect(wallPausedAt({ lastUpdatedAt: last, refreshMs: 30_000, now: NOW })).toEqual(last);
    expect(
      wallPausedAt({ lastUpdatedAt: new Date(NOW.getTime() - 59_000), refreshMs: 30_000, now: NOW }),
    ).toBeNull();
    expect(wallPausedAt({ lastUpdatedAt: undefined, refreshMs: 30_000, now: NOW })).toBeNull();
  });
});

describe("isUnauthorizedError", () => {
  it("recognizes oRPC and HTTP 401s only", () => {
    expect(isUnauthorizedError({ error: { code: "UNAUTHORIZED" } })).toBe(true);
    expect(isUnauthorizedError({ error: { status: 401 } })).toBe(true);
    expect(isUnauthorizedError({ error: { code: "FORBIDDEN" } })).toBe(false);
    expect(isUnauthorizedError({ error: null })).toBe(false);
  });
});

describe("wallTokenFromHash", () => {
  it("reads the token from the fragment", () => {
    expect(wallTokenFromHash({ hash: "#ckwall_abc" })).toBe("ckwall_abc");
    expect(wallTokenFromHash({ hash: "" })).toBeNull();
    expect(wallTokenFromHash({ hash: "#" })).toBeNull();
  });
});

describe("wallKpiCells", () => {
  it("always shows down, degraded and up; maintenance and no data only when present", () => {
    expect(
      wallKpiCells({ kpis: { down: 1, degraded: 0, maintenance: 0, up: 3, nodata: 0 }, known: true }).map(
        (c) => c.label,
      ),
    ).toEqual(["Down", "Degraded", "Up"]);
    expect(
      wallKpiCells({ kpis: { down: 0, degraded: 0, maintenance: 2, up: 3, nodata: 1 }, known: true }).map(
        (c) => c.label,
      ),
    ).toEqual(["Down", "Degraded", "Up", "Maintenance", "No data"]);
  });

  it("says no zero while nothing is known (DEF-39)", () => {
    const zeros = { down: 0, degraded: 0, maintenance: 0, up: 0, nodata: 8 };
    // Loading, and answered but nothing ever reported.
    const loading = wallKpiCells({ kpis: { ...zeros, up: 3 }, known: false });
    expect(loading.map((cell) => cell.value)).toEqual([null, null, null]);
    expect(wallKpiCells({ kpis: zeros, known: true }).map((cell) => cell.value)).toEqual([
      null,
      null,
      null,
      8,
    ]);
    // A measured zero is an answer.
    expect(wallKpiCells({ kpis: { ...zeros, up: 1 }, known: true })[0].value).toBe(0);
  });
});
