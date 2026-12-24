import { describe, expect, it } from "bun:test";
import type { NodeStatus } from "./dependencyDisplay.logic";
import {
  READABLE_ZOOM,
  dependencyListRows,
  firstViewIds,
  fitZoom,
  mapLayout,
  placedPositions,
  resetMapLayout,
  resolveView,
  type MapBox,
} from "./dependencyMap.logic";

const canvas = { width: 1200, height: 700 };
const box = (id: string, x: number, y: number, status: NodeStatus = "operational"): MapBox => ({
  id,
  status,
  x,
  y,
  width: 200,
  height: 120,
});

describe("firstViewIds", () => {
  it("shows the whole map when it stays readable", () => {
    const boxes = [box("a", 0, 0), box("b", 300, 0), box("c", 600, 200, "down")];
    expect(firstViewIds({ boxes, edges: [], canvas }).toSorted()).toEqual(["a", "b", "c"]);
  });

  it("opens on the one failing system of a big map, at a readable size", () => {
    const boxes = Array.from({ length: 60 }, (_, index) =>
      box(`s${index}`, (index % 10) * 400, Math.floor(index / 10) * 250),
    );
    boxes[57] = { ...boxes[57], status: "down" };
    const edges = [{ source: "s56", target: "s57" }];
    const ids = firstViewIds({ boxes, edges, canvas });
    expect(ids).toContain("s57");
    expect(ids).toContain("s56");
    expect(ids.length).toBeLessThan(boxes.length);
    const shown = boxes.filter((item) => ids.includes(item.id));
    expect(fitZoom({ boxes: shown, canvas })).toBeGreaterThanOrEqual(READABLE_ZOOM);
  });

  it("puts a down system before a degraded one that is too far away", () => {
    const boxes = [box("degraded", 0, 0, "degraded"), box("down", 9000, 0, "down")];
    expect(firstViewIds({ boxes, edges: [], canvas })).toEqual(["down"]);
  });

  it("shows nothing on an empty map", () => {
    expect(firstViewIds({ boxes: [], edges: [], canvas })).toEqual([]);
  });
});

describe("mapLayout", () => {
  const edges = [{ source: "a", target: "b" }];

  it("places every system and never moves a placed one", () => {
    const layout = mapLayout({
      systemIds: ["a", "b", "alone", "new"],
      placed: [{ systemId: "a", x: 5, y: 7 }],
      edges,
    });
    expect([...layout.keys()].toSorted()).toEqual(["a", "alone", "b", "new"]);
    expect(layout.get("a")).toEqual({ x: 5, y: 7 });
  });

  it("lays connected systems out the same with or without lonely ones", () => {
    const lonely = Array.from({ length: 20 }, (_, index) => `lonely-${index}`);
    const alone = mapLayout({ systemIds: ["a", "b"], placed: [], edges });
    const mixed = mapLayout({ systemIds: [...lonely, "a", "b"], placed: [], edges });
    expect(mixed.get("a")).toEqual(alone.get("a"));
    expect(mixed.get("b")).toEqual(alone.get("b"));
    expect(resetMapLayout({ systemIds: [...lonely, "a", "b"], edges })).toEqual(mixed);
  });
});

describe("placedPositions", () => {
  it("does not keep the made-up place of a hidden box", () => {
    const placed = placedPositions({
      saved: [
        { systemId: "saved-hidden", x: 1, y: 2 },
        { systemId: "moved", x: 0, y: 0 },
      ],
      nodes: [
        { id: "saved-hidden", hidden: true, position: { x: 9, y: 9 } },
        { id: "moved", position: { x: 5, y: 6 } },
        { id: "hidden", hidden: true, position: { x: 7, y: 8 } },
      ],
    });
    expect(placed).toEqual([
      { systemId: "saved-hidden", x: 1, y: 2 },
      { systemId: "moved", x: 5, y: 6 },
    ]);
  });

  it("lays a system out next to its first dependency as if it were new", () => {
    const edges = [{ source: "a", target: "b" }];
    const before = mapLayout({ systemIds: ["a", "b"], placed: [], edges: [] });
    const nodes = [...before].map(([id, position]) => ({ id, hidden: true, position }));
    expect(
      mapLayout({ systemIds: ["a", "b"], placed: placedPositions({ saved: [], nodes }), edges }),
    ).toEqual(mapLayout({ systemIds: ["a", "b"], placed: [], edges }));
  });
});

describe("dependencyListRows", () => {
  it("lists connected systems worst first with their neighbors", () => {
    expect(
      dependencyListRows({
        systems: [
          { id: "a", name: "A", status: "operational" },
          { id: "b", name: "B", status: "down" },
          { id: "c", name: "C", status: "down" },
        ],
        edges: [{ source: "a", target: "b" }],
      }),
    ).toEqual([
      { id: "b", status: "down", dependsOn: [], usedBy: ["a"] },
      { id: "a", status: "operational", dependsOn: ["b"], usedBy: [] },
    ]);
  });
});

describe("resolveView", () => {
  it("opens the list on a phone unless the URL says otherwise", () => {
    expect(resolveView({ param: null, isMobile: true })).toBe("list");
    expect(resolveView({ param: null, isMobile: false })).toBe("map");
    expect(resolveView({ param: "map", isMobile: true })).toBe("map");
    expect(resolveView({ param: "nonsense", isMobile: false })).toBe("map");
  });
});
