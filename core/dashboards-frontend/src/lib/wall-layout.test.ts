import { describe, expect, it } from "bun:test";
import {
  DASHBOARD_WIDGET_PANEL_TYPE,
  type Panel,
  type WallPanelSnapshot,
} from "@checkstack/dashboards-common";
import {
  WALL_MIN_SCALE,
  estimateWidgetRows,
  wallGridHeightPx,
  wallLayout,
  wallRows,
  wallScale,
} from "./wall-layout";

function panel(
  id: string,
  gridPos: Panel["gridPos"],
  overrides: Partial<Panel> = {},
): Panel {
  return {
    id,
    type: "dashboards.timeseries",
    title: id,
    gridPos,
    queries: [],
    options: {},
    ...overrides,
  };
}

function widgetSnapshot(
  panelId: string,
  rows: number,
): [string, WallPanelSnapshot] {
  return [
    panelId,
    {
      panelId,
      queries: [],
      widget: {
        status: "ok",
        visualization: "dashboards.table",
        truncated: false,
        frames: [
          {
            kind: "table",
            columns: [{ key: "a", label: "A", type: "string" }],
            rows: Array.from({ length: rows }, () => ({ a: "x" })),
          },
        ],
      },
    },
  ];
}

describe("wallGridHeightPx", () => {
  it("matches the app grid (30 px rows, 8 px gaps)", () => {
    expect(wallGridHeightPx({ rows: 1 })).toBe(30);
    expect(wallGridHeightPx({ rows: 3 })).toBe(3 * 30 + 2 * 8);
    expect(wallGridHeightPx({ rows: 0 })).toBe(0);
  });
});

describe("estimateWidgetRows", () => {
  it("is undefined for a widget without table content", () => {
    expect(estimateWidgetRows({ widget: undefined })).toBeUndefined();
    expect(
      estimateWidgetRows({ widget: { status: "unsupported", message: "no" } }),
    ).toBeUndefined();
  });

  it("collapses an empty table and grows with its rows", () => {
    const empty = widgetSnapshot("w", 0)[1].widget;
    const ten = widgetSnapshot("w", 10)[1].widget;
    const twenty = widgetSnapshot("w", 20)[1].widget;
    expect(estimateWidgetRows({ widget: empty })).toBe(0);
    const tenRows = estimateWidgetRows({ widget: ten }) ?? 0;
    const twentyRows = estimateWidgetRows({ widget: twenty }) ?? 0;
    expect(tenRows).toBeGreaterThan(5);
    expect(twentyRows).toBeGreaterThan(tenRows);
  });
});

describe("wallLayout", () => {
  const widget = (id: string, gridPos: Panel["gridPos"], options = {}) =>
    panel(id, gridPos, {
      type: DASHBOARD_WIDGET_PANEL_TYPE,
      options: { widgetId: "dashboard.system-health", ...options },
    });

  it("keeps the stored layout when nothing sizes to its content", () => {
    const panels = [panel("a", { x: 0, y: 0, w: 12, h: 8 }), panel("b", { x: 12, y: 0, w: 12, h: 40 })];
    const layout = wallLayout({ panels, snapshots: new Map() });
    expect(layout.get("a")).toEqual({ x: 0, y: 0, w: 12, h: 8 });
    expect(layout.get("b")).toEqual({ x: 12, y: 0, w: 12, h: 40 });
  });

  it("sizes an auto widget to its served rows and moves the panels below it", () => {
    const panels = [
      widget("w", { x: 0, y: 0, w: 24, h: 14 }),
      panel("below", { x: 0, y: 14, w: 24, h: 6 }),
    ];
    const layout = wallLayout({
      panels,
      snapshots: new Map([widgetSnapshot("w", 2)]),
    });
    const w = layout.get("w");
    expect(w && w.h).toBeLessThan(14);
    expect(layout.get("below")?.y).toBe(w?.h);
  });

  it("collapses an empty widget and keeps a fixed-height widget as stored", () => {
    const panels = [
      widget("empty", { x: 0, y: 0, w: 24, h: 4 }),
      widget("fixed", { x: 0, y: 4, w: 24, h: 9 }, { height: "fixed" }),
    ];
    const layout = wallLayout({
      panels,
      snapshots: new Map([widgetSnapshot("empty", 0), widgetSnapshot("fixed", 1)]),
    });
    expect(layout.get("empty")?.h).toBe(0);
    expect(layout.get("fixed")).toEqual({ x: 0, y: 0, w: 24, h: 9 });
  });
});

describe("wallRows", () => {
  it("is the bottom edge of the lowest visible panel", () => {
    const rows = wallRows({
      positions: new Map([
        ["a", { x: 0, y: 0, w: 6, h: 4 }],
        ["b", { x: 0, y: 4, w: 6, h: 10 }],
        ["gone", { x: 0, y: 99, w: 6, h: 0 }],
      ]),
    });
    expect(rows).toBe(14);
  });
});

describe("wallScale", () => {
  it("never enlarges a short layout", () => {
    expect(wallScale({ naturalHeight: 400, availableHeight: 1000 })).toBe(1);
  });

  it("shrinks a tall layout to fit", () => {
    expect(wallScale({ naturalHeight: 2000, availableHeight: 1000 })).toBe(0.5);
  });

  it("stops at the minimum so a huge layout stays readable", () => {
    expect(wallScale({ naturalHeight: 100_000, availableHeight: 1000 })).toBe(
      WALL_MIN_SCALE,
    );
  });

  it("is 1 while the size is unknown", () => {
    expect(wallScale({ naturalHeight: 500, availableHeight: 0 })).toBe(1);
  });
});
