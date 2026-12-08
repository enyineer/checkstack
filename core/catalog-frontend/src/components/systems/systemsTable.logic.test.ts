import { describe, expect, it } from "bun:test";
import type { Group, System } from "@checkstack/catalog-common";
import {
  buildSystemsTableRows,
  catalogHealthToStatus,
  parseSystemsView,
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
});
