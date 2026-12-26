import { describe, expect, it } from "bun:test";
import type { Group, System } from "@checkstack/catalog-common";
import {
  splitGroupChips,
  buildSystemsTableRows,
  catalogHealthToStatus,
  overlayVerdicts,
  parseSystemsView,
  resolveSystemStatuses,
  sortSystemsWorstFirst,
} from "./systemsTable.logic";

const at = new Date("2026-01-01T00:00:00Z");
const system = (id: string, name: string): System => ({
  id,
  name,
  description: null,
  metadata: null,
  createdAt: at,
  updatedAt: at,
});
const group = (id: string, name: string, sortOrder: number, systemIds: string[]): Group => ({
  id,
  name,
  sortOrder,
  systemIds,
  metadata: null,
  createdAt: at,
  updatedAt: at,
});

describe("parseSystemsView", () => {
  it("defaults to the table", () => {
    expect(parseSystemsView(null)).toBe("table");
    expect(parseSystemsView("nonsense")).toBe("table");
    expect(parseSystemsView("grouped")).toBe("grouped");
  });
});

describe("catalogHealthToStatus", () => {
  it("maps browse health to Porcelain statuses, unknown to no data", () => {
    expect(catalogHealthToStatus("healthy")).toBe("up");
    expect(catalogHealthToStatus("degraded")).toBe("degraded");
    expect(catalogHealthToStatus("unhealthy")).toBe("down");
    expect(catalogHealthToStatus(undefined)).toBe("nodata");
  });
});

describe("buildSystemsTableRows", () => {
  const systems = [
    system("a", "api"),
    system("b", "billing"),
    system("c", "checkout"),
    system("d", "docs"),
  ];
  const groups = [
    group("g2", "Second", 2, ["a"]),
    group("g1", "First", 1, ["a", "c"]),
  ];

  it("sorts worst first, then by name, and lists groups in group order", () => {
    const rows = buildSystemsTableRows({
      systems,
      groups,
      statuses: { a: "healthy", b: "degraded", c: "unhealthy" },
    });
    expect(rows.map((row) => [row.system.id, row.status, row.groupNames])).toEqual([
      ["c", "down", ["First"]],
      ["b", "degraded", []],
      ["d", "nodata", []],
      ["a", "up", ["First", "Second"]],
    ]);
  });

  it("carries each row's group ids (for the group Follow buttons) in group order", () => {
    const rows = buildSystemsTableRows({ systems, groups, statuses: undefined });
    const api = rows.find((row) => row.system.id === "a");
    expect(api?.groups).toEqual([
      { id: "g1", name: "First" },
      { id: "g2", name: "Second" },
    ]);
    expect(rows.find((row) => row.system.id === "b")?.groups).toEqual([]);
  });

  it("orders by name when no health source reported", () => {
    const rows = buildSystemsTableRows({ systems: systems.toReversed(), groups: [], statuses: undefined });
    expect(rows.map((row) => row.system.name)).toEqual([
      "api",
      "billing",
      "checkout",
      "docs",
    ]);
    expect(new Set(rows.map((row) => row.status))).toEqual(new Set(["nodata"]));
  });

  it("a system with passing checks but a major incident or breaching SLO is down and sorts first", () => {
    const rows = buildSystemsTableRows({
      systems,
      groups: [],
      // Every check passes ...
      statuses: { a: "healthy", b: "healthy", c: "healthy", d: "healthy" },
      // ... but triage's verdict takes `d` down and `b` degraded; `c` only has
      // a minor (neutral) incident.
      verdicts: new Map([
        ["d", "down"],
        ["b", "degraded"],
        ["c", null],
      ]),
    });
    expect(rows.map((row) => [row.system.id, row.status])).toEqual([
      ["d", "down"],
      ["b", "degraded"],
      ["a", "up"],
      ["c", "up"],
    ]);
  });

  it("an environment-scoped view agrees on one slice: staging failing is up in prod, down in staging", () => {
    // Both inputs are read for the SAME environment (health via
    // `getBulkSystemHealthStatus({ environmentId })`, triage via
    // `getIssues({ environmentId })`), so a row never mixes slices.
    const only = [system("a", "api")];
    const inEnvironment = (healthStatus: "healthy" | "unhealthy", verdict: "down" | null) =>
      buildSystemsTableRows({
        systems: only,
        groups: [],
        statuses: { a: healthStatus },
        verdicts: new Map([["a", verdict]]),
      })[0]?.status;
    expect(inEnvironment("healthy", null)).toBe("up"); // prod slice
    expect(inEnvironment("unhealthy", "down")).toBe("down"); // staging slice
    // A staging-only major incident does not reach the prod slice's verdict.
    expect(inEnvironment("healthy", null)).toBe("up");
  });

  it("an issue verdict on a system without checks is down, not no data", () => {
    const rows = buildSystemsTableRows({
      systems: [system("a", "api")],
      groups: [],
      statuses: {},
      verdicts: new Map([["a", "down"]]),
    });
    expect(rows[0]?.status).toBe("down");
  });
});

describe("overlayVerdicts", () => {
  it("only makes health worse and leaves it alone without verdicts", () => {
    const statuses = { a: "healthy", b: "degraded", c: "healthy" } as const;
    expect(overlayVerdicts({ statuses, verdicts: undefined })).toEqual(statuses);
    expect(
      overlayVerdicts({
        statuses,
        verdicts: new Map([
          ["a", "down"],
          ["b", "degraded"],
          ["c", null],
          ["d", "degraded"],
        ]),
      }),
    ).toEqual({ a: "unhealthy", b: "degraded", c: "healthy", d: "degraded" });
    expect(overlayVerdicts({ statuses: null, verdicts: new Map() })).toEqual({});
    expect(overlayVerdicts({ statuses: null, verdicts: undefined })).toBeNull();
  });
});

describe("resolveSystemStatuses", () => {
  it("lets a down verdict win over passing checks", () => {
    const systems = [{ id: "a", name: "A" }] as unknown as System[];
    const map = resolveSystemStatuses({
      systems,
      statuses: { a: "healthy" },
      verdicts: new Map([["a", "down"]]),
    });
    expect(map.get("a")).toBe("down");
  });
});

describe("splitGroupChips", () => {
  const groups = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ name: `Group ${String(index).padStart(2, "0")}` }));

  it("never needs more than four chips, however many groups there are", () => {
    for (const count of [0, 1, 3, 4, 5, 14, 200]) {
      const { shown, moreCount } = splitGroupChips({ groups: groups(count) });
      expect(shown.length + (moreCount > 0 ? 1 : 0)).toBeLessThanOrEqual(4);
      expect(shown.length + moreCount).toBe(count);
    }
  });

  it("folds 14 groups into three and '+11 more'", () => {
    expect(splitGroupChips({ groups: groups(14) }).moreCount).toBe(11);
  });
});

describe("sortSystemsWorstFirst", () => {
  const systems = [system("a", "Zeta"), system("b", "Mail"), system("c", "Api"), system("d", "Alpha")];

  it("orders a group like the table: worst first, then by name", () => {
    const statusBySystemId = new Map([
      ["a", "up"],
      ["b", "down"],
      ["c", "up"],
      ["d", "degraded"],
    ] as const);
    expect(sortSystemsWorstFirst({ systems, statusBySystemId }).map((s) => s.name)).toEqual([
      "Mail",
      "Alpha",
      "Api",
      "Zeta",
    ]);
  });

  it("orders by name while no status is known", () => {
    expect(sortSystemsWorstFirst({ systems, statusBySystemId: undefined }).map((s) => s.name)).toEqual([
      "Alpha",
      "Api",
      "Mail",
      "Zeta",
    ]);
  });
});
