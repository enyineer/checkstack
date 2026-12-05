import { describe, expect, it } from "bun:test";
import type { Panel } from "@checkstack/dashboards-common";
import {
  addPanel,
  applyLayout,
  duplicatePanel,
  findFreePosition,
  nextRefId,
  sortPanelsForReading,
} from "./layout";

const panel = (id: string, x: number, y: number, w: number, h: number): Panel => ({
  id,
  type: "dashboards.stat",
  title: id,
  gridPos: { x, y, w, h },
  queries: [],
  options: {},
});

describe("findFreePosition", () => {
  it("fills the first gap in reading order", () => {
    const panels = [panel("a", 0, 0, 12, 8)];
    expect(findFreePosition({ panels, w: 12, h: 8 })).toEqual({ x: 12, y: 0, w: 12, h: 8 });
  });

  it("goes below when a row is full", () => {
    const panels = [panel("a", 0, 0, 24, 4)];
    expect(findFreePosition({ panels, w: 6, h: 4 })).toEqual({ x: 0, y: 4, w: 6, h: 4 });
  });

  it("clamps oversize widths to the grid", () => {
    expect(findFreePosition({ panels: [], w: 99, h: 3 })).toEqual({ x: 0, y: 0, w: 24, h: 3 });
  });
});

describe("addPanel / duplicatePanel", () => {
  it("adds without overlap", () => {
    const panels = addPanel({
      panels: [panel("a", 0, 0, 8, 4)],
      panel: { ...panel("b", 0, 0, 8, 4) },
    });
    expect(panels[1].gridPos).toEqual({ x: 8, y: 0, w: 8, h: 4 });
  });

  it("duplicates with a new id and deep-copied queries", () => {
    const source = {
      ...panel("a", 0, 0, 8, 4),
      queries: [{ refId: "A", dataSourceId: "x.y", query: { k: 1 }, hidden: false }],
    };
    const panels = duplicatePanel({ panels: [source], panelId: "a" });
    expect(panels).toHaveLength(2);
    expect(panels[1].id).not.toBe("a");
    expect(panels[1].title).toBe("a (copy)");
    expect(panels[1].queries[0].query).not.toBe(source.queries[0].query);
    expect(duplicatePanel({ panels: [source], panelId: "missing" })).toEqual([source]);
  });
});

describe("applyLayout", () => {
  it("returns the same array when nothing moved", () => {
    const panels = [panel("a", 0, 0, 8, 4)];
    expect(applyLayout({ panels, layout: [{ i: "a", x: 0, y: 0, w: 8, h: 4 }] })).toBe(panels);
  });

  it("applies moved positions", () => {
    const panels = [panel("a", 0, 0, 8, 4)];
    const next = applyLayout({ panels, layout: [{ i: "a", x: 4, y: 2, w: 6, h: 5 }] });
    expect(next[0].gridPos).toEqual({ x: 4, y: 2, w: 6, h: 5 });
  });
});

describe("helpers", () => {
  it("sorts panels in reading order", () => {
    const sorted = sortPanelsForReading({
      panels: [panel("c", 0, 4, 1, 1), panel("b", 6, 0, 1, 1), panel("a", 0, 0, 1, 1)],
    });
    expect(sorted.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("allocates refIds A..Z then AA", () => {
    expect(nextRefId({ existing: [] })).toBe("A");
    expect(nextRefId({ existing: ["A", "B"] })).toBe("C");
    const all = Array.from({ length: 26 }, (_, i) => String.fromCodePoint(65 + i));
    expect(nextRefId({ existing: all })).toBe("AA");
  });
});
