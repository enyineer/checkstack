import { describe, expect, it } from "bun:test";
import type { StatusKind } from "@checkstack/common";
import {
  WALL_HEARTBEAT_BUCKETS,
  WallSnapshotSchema,
  type TriageIssue,
  type TriageIssueDraft,
} from "@checkstack/triage-common";
import { computeSystemIssues } from "./aggregate";
import {
  buildWallSnapshot,
  countKpis,
  incidentReferenceOf,
  mergeTimelines,
  planWallWindow,
  selectWallSystems,
  viaSystemIdOf,
} from "./wall";
import { testKind } from "./kinds.test-utils";

const NOW = new Date("2026-12-08T12:04:00Z");

const issuesOf = (
  drafts: Array<Partial<TriageIssueDraft> & { systemId: string }>,
  sourceId = "healthcheck",
  kind: "check" | "dependency" = "check",
): Map<string, TriageIssue[]> =>
  computeSystemIssues({
    sources: [
      {
        sourceId,
        kinds: [testKind(kind)],
        drafts: drafts.map((d) => ({
          dedupeKey: "k",
          severity: "error",
          title: "Internal check title",
          detail: "internal detail",
          ...d,
        })),
      },
    ],
  });

describe("planWallWindow", () => {
  it("covers 6 h in 36 buckets ending on the next 10-minute boundary", () => {
    const window = planWallWindow({ now: NOW });
    expect(window.buckets).toBe(WALL_HEARTBEAT_BUCKETS);
    expect(window.to.toISOString()).toBe("2026-12-08T12:10:00.000Z");
    expect(window.from.toISOString()).toBe("2026-12-08T06:10:00.000Z");
  });

  it("asks the same window for every poll inside one bucket (cache-friendly)", () => {
    const a = planWallWindow({ now: new Date("2026-12-08T12:00:01Z") });
    const b = planWallWindow({ now: new Date("2026-12-08T12:09:59Z") });
    expect(a.to.getTime()).toBe(b.to.getTime());
  });
});

describe("mergeTimelines", () => {
  it("lets an explaining bucket win, otherwise takes the worst, null when nobody knows", () => {
    const b = (statuses: Array<StatusKind | null>, explains = false) =>
      statuses.map((status) => ({ status, ...(explains && status ? { explains } : {}) }));
    const merged = mergeTimelines({
      buckets: 4,
      timelines: [
        { buckets: b(["up", "down", "degraded", null]) },
        { buckets: b([null, "maintenance", null, null], true), nextMaintenanceAt: "2026-12-08T14:00:00Z" },
        undefined,
        { buckets: b(["degraded", null, "up", null]), nextMaintenanceAt: "2026-12-08T13:00:00Z" },
      ],
    });
    expect(merged.heartbeat).toEqual(["degraded", "maintenance", "degraded", null]);
    expect(merged.nextMaintenanceAt).toBe("2026-12-08T13:00:00Z");
  });
});

describe("viaSystemIdOf", () => {
  it("names the first upstream when a system only has dependency issues", () => {
    const issues = issuesOf(
      [
        { systemId: "b", dedupeKey: "1", causedBySystemId: "z-up" },
        { systemId: "b", dedupeKey: "2", causedBySystemId: "a-up" },
      ],
      "dependency",
      "dependency",
    ).get("b");
    expect(viaSystemIdOf({ issues: issues ?? [] })).toBe("a-up");
  });

  it("is null when the system has a problem of its own", () => {
    const own = issuesOf([{ systemId: "b" }]).get("b") ?? [];
    expect(viaSystemIdOf({ issues: own })).toBeNull();
    expect(viaSystemIdOf({ issues: [] })).toBeNull();
  });
});

describe("selectWallSystems", () => {
  it("keeps systems with problems when the scope is larger than the wall", () => {
    const issues = issuesOf([{ systemId: "zzz" }]);
    const selected = selectWallSystems({
      systemIds: ["a", "b", "zzz", "a"],
      issuesBySystem: issues,
      limit: 2,
    });
    expect(selected.systemIds).toEqual(["zzz", "a"]);
    expect(selected.truncated).toBe(true);
  });

  it("does not truncate a small scope", () => {
    expect(
      selectWallSystems({ systemIds: ["a"], issuesBySystem: new Map() }).truncated,
    ).toBe(false);
  });
});

describe("buildWallSnapshot", () => {
  const window = planWallWindow({ now: NOW });
  const full = (status: "up" | null) =>
    Array.from({ length: window.buckets }, () => ({ status }));

  const issues = new Map([
    ...issuesOf([{ systemId: "api", since: "2026-12-08T11:30:00Z" }]),
    ...issuesOf(
      [{ systemId: "web", causedBySystemId: "api", severity: "warn" }],
      "dependency",
      "dependency",
    ),
  ]);

  const build = (revealIds: boolean) =>
    buildWallSnapshot({
      title: "Lobby TV",
      window,
      now: NOW,
      revealIds,
      truncated: false,
      incomplete: false,
      systems: [
        { systemId: "quiet", name: "Quiet", issues: [], timelines: [undefined] },
        { systemId: "db", name: "Database", issues: [], timelines: [{ buckets: full("up") }] },
        { systemId: "web", name: "Web", issues: issues.get("web") ?? [], timelines: [] },
        { systemId: "api", name: "Checkout API", issues: issues.get("api") ?? [], timelines: [] },
      ],
    });

  it("sorts worst first and derives status, since, via and counts", () => {
    const snapshot = build(true);
    expect(snapshot.tiles.map((t) => [t.name, t.status])).toEqual([
      ["Checkout API", "down"],
      ["Web", "degraded"],
      ["Quiet", "nodata"],
      ["Database", "up"],
    ]);
    const web = snapshot.tiles.find((t) => t.name === "Web");
    expect(web?.viaName).toBe("Checkout API");
    expect(snapshot.tiles[0]?.since).toBe("2026-12-08T11:30:00Z");
    expect(snapshot.tiles[0]?.issueCount).toBe(1);
    expect(snapshot.kpis).toEqual({ down: 1, degraded: 1, maintenance: 0, up: 1, nodata: 1 });
    expect(snapshot.tiles.every((t) => t.heartbeat.length === window.buckets)).toBe(true);
  });

  it("reveals system ids only on a signed-in wall", () => {
    expect(build(true).tiles.map((t) => t.key).toSorted()).toEqual(
      ["api", "db", "quiet", "web"],
    );
    const anonymous = build(false);
    expect(anonymous.tiles.every((t) => /^t\d+$/.test(t.key))).toBe(true);
  });

  it("emits only the public-safe allow-list (no issue titles, details or ids)", () => {
    const json = JSON.stringify(build(false));
    expect(json).not.toContain("Internal check title");
    expect(json).not.toContain("internal detail");
    expect(json).not.toContain("healthcheck:");
    expect(json).not.toContain('"api"');
    expect(Object.keys(build(false).tiles[0] ?? {}).toSorted()).toEqual(
      Object.keys(WallSnapshotSchema.shape.tiles.element.shape).toSorted(),
    );
  });

  it("never names an upstream the wall does not show", () => {
    const snapshot = buildWallSnapshot({
      title: "x",
      window,
      now: NOW,
      revealIds: false,
      truncated: false,
      incomplete: false,
      systems: [{ systemId: "web", name: "Web", issues: issues.get("web") ?? [], timelines: [] }],
    });
    expect(snapshot.tiles[0]?.viaName).toBeNull();
  });
});

describe("countKpis", () => {
  it("counts paused as no data", () => {
    const tile = {
      key: "k",
      name: "n",
      since: null,
      issueCount: 0,
      incidentReference: null,
      viaName: null,
      nextMaintenanceAt: null,
      heartbeat: [],
    };
    expect(
      countKpis({
        tiles: [
          { ...tile, status: "paused" },
          { ...tile, status: "maintenance" },
        ],
      }),
    ).toEqual({ down: 0, degraded: 0, maintenance: 1, up: 0, nodata: 1 });
  });
});

describe("incident references on tiles", () => {
  const window = planWallWindow({ now: NOW });
  const incidents = issuesOf(
    [
      { systemId: "api", dedupeKey: "a", severity: "error", reference: "INC-12", since: "2026-12-08T10:00:00Z" },
      { systemId: "api", dedupeKey: "b", severity: "critical", reference: "INC-30", since: "2026-12-08T11:00:00Z" },
      { systemId: "api", dedupeKey: "c", severity: "critical", reference: "INC-9", since: "2026-12-08T09:00:00Z" },
      { systemId: "web", dedupeKey: "d", severity: "warn" },
    ],
    "incident",
    "check",
  );

  it("names the most severe incident, the oldest first among equals", () => {
    // The helper only looks at `kind: "incident"` issues, so re-kind them.
    const api = (incidents.get("api") ?? []).map((i) => ({ ...i, kind: "incident" as const }));
    expect(incidentReferenceOf({ issues: api })).toBe("INC-9");
  });

  it("is null without an incident reference", () => {
    expect(incidentReferenceOf({ issues: [] })).toBeNull();
    expect(incidentReferenceOf({ issues: incidents.get("web") ?? [] })).toBeNull();
  });

  it("puts only the bare reference on the (public) tile, never the title", () => {
    const api = (incidents.get("api") ?? []).map((i) => ({
      ...i,
      kind: "incident" as const,
      title: "Payments database is on fire",
    }));
    const snapshot = buildWallSnapshot({
      title: "Lobby",
      window,
      now: NOW,
      revealIds: false,
      truncated: false,
      incomplete: false,
      systems: [{ systemId: "api", name: "API", issues: api, timelines: [] }],
    });
    expect(snapshot.tiles[0]?.incidentReference).toBe("INC-9");
    expect(JSON.stringify(snapshot)).not.toContain("on fire");
  });
});
