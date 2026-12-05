import { describe, expect, it } from "bun:test";
import {
  buildDefaultHomeDashboard,
  buildDefaultHomePanels,
  markResizedWidgetsFixed,
  rowsForHeight,
  widgetHeightMode,
  widgetPanel,
} from "./home";

const widgets = [
  { id: "dashboard.welcome", title: "Welcome", defaultSize: { w: 24, h: 6 } },
  {
    id: "announcement.dashboard.cards",
    title: "Announcements",
    defaultSize: { w: 40, h: 1 },
  },
  {
    id: "dashboard.system-health",
    title: "System health",
    defaultSize: { w: 24, h: 14 },
  },
];

describe("buildDefaultHomePanels", () => {
  it("stacks widgets top to bottom in the given order", () => {
    const panels = buildDefaultHomePanels({ widgets });
    expect(panels.map((p) => [p.options.widgetId, p.gridPos])).toEqual([
      ["dashboard.welcome", { x: 0, y: 0, w: 24, h: 6 }],
      // Clamped to the grid width and a minimum height.
      ["announcement.dashboard.cards", { x: 0, y: 6, w: 24, h: 2 }],
      ["dashboard.system-health", { x: 0, y: 8, w: 24, h: 14 }],
    ]);
    expect(new Set(panels.map((p) => p.id)).size).toBe(3);
    expect(
      panels.every(
        (p) => p.type === "dashboards.widget" && p.queries.length === 0,
      ),
    ).toBe(true);
  });

  it("builds an unsaved global dashboard", () => {
    const home = buildDefaultHomeDashboard({ widgets });
    expect(home.id).toBe("");
    expect(home.systemId).toBeNull();
    expect(home.panels).toHaveLength(3);
  });
});

describe("rowsForHeight", () => {
  it("fits the content into whole rows", () => {
    expect(rowsForHeight({ px: 30, rowHeight: 30, margin: 8 })).toBe(1);
    expect(rowsForHeight({ px: 31, rowHeight: 30, margin: 8 })).toBe(2);
    expect(rowsForHeight({ px: 68, rowHeight: 30, margin: 8 })).toBe(2);
    expect(rowsForHeight({ px: 0, rowHeight: 30, margin: 8 })).toBe(1);
  });
});

describe("markResizedWidgetsFixed", () => {
  const widget = widgetPanel({
    widget: {
      id: "dashboard.system-health",
      title: "System health",
      defaultSize: { w: 12, h: 10 },
    },
    id: "w1",
    gridPos: { x: 0, y: 0, w: 12, h: 10 },
  });

  it("fixes the height of a widget resized vertically", () => {
    const after = [{ ...widget, gridPos: { ...widget.gridPos, h: 6 } }];
    const [panel] = markResizedWidgetsFixed({ before: [widget], after });
    expect(widgetHeightMode({ panel })).toBe("fixed");
    expect(panel.gridPos.h).toBe(6);
  });

  it("leaves moved or widened widgets on auto height", () => {
    const after = [
      { ...widget, gridPos: { ...widget.gridPos, x: 6, y: 4, w: 8 } },
    ];
    expect(markResizedWidgetsFixed({ before: [widget], after })).toBe(after);
  });

  it("ignores regular panels", () => {
    const chart = {
      ...widget,
      id: "p1",
      type: "dashboards.timeseries",
      options: {},
    };
    const after = [{ ...chart, gridPos: { ...chart.gridPos, h: 4 } }];
    expect(markResizedWidgetsFixed({ before: [chart], after })).toBe(after);
  });
});
