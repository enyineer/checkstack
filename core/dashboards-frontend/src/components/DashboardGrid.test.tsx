import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import type React from "react";
import { cleanup, renderPlugin } from "@checkstack/test-utils-frontend";
import { staticRead } from "@checkstack/frontend-api";
import type {
  DashboardDataSourceMetadata,
  DataFrame,
  Panel,
  VisualizationProps,
} from "@checkstack/dashboards-common";
import type { RegisteredDataSource, RegisteredVisualization } from "../hooks/registries";
import { builtinVisualizations } from "../visualizations/builtins";
import { StatViz } from "../visualizations/StatViz";
import { StatusViz } from "../visualizations/StatusViz";
import { TextViz } from "../visualizations/TextViz";
import { DashboardGrid, panelPixelHeight } from "./DashboardGrid";
import { PanelViewDialog } from "./PanelViewDialog";

/** A phone: every element is 390 px wide. */
const PHONE = 390;
const realObserver = globalThis.ResizeObserver;
const realRect = Element.prototype.getBoundingClientRect;
const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");

beforeAll(() => {
  const size = { width: PHONE, height: 200 };
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe() {
      const entry = { contentRect: size, borderBoxSize: [] } as unknown as ResizeObserverEntry;
      this.callback([entry], this);
    }
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.getBoundingClientRect = function () {
    return { ...realRect.call(this), ...size, toJSON: () => size };
  };
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => PHONE,
  });
});
afterAll(() => {
  globalThis.ResizeObserver = realObserver;
  Element.prototype.getBoundingClientRect = realRect;
  if (realWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", realWidth);
});
afterEach(() => cleanup());

const Chart: React.FC<VisualizationProps> = ({ height }) => <p>chart {height}</p>;
const COMPONENTS: Record<string, React.FC<VisualizationProps>> = {
  "dashboards.stat": StatViz,
  "dashboards.status": StatusViz,
  "dashboards.text": TextViz,
};
const visualizations = new Map<string, RegisteredVisualization>(
  builtinVisualizations.flatMap(({ metadata }) =>
    metadata ? [[metadata.id, { metadata, Component: COMPONENTS[metadata.id] ?? Chart }] as const] : [],
  ),
);

const FRAMES: Record<string, DataFrame[]> = {
  number: [
    { kind: "timeseries", series: [{ id: "a", name: "a", points: [{ t: 1, v: 5 }] }] },
  ],
  checks: [
    {
      kind: "table",
      columns: [
        { key: "name", label: "Name", type: "string" },
        { key: "status", label: "Status", type: "status" },
      ],
      rows: [{ name: "api", status: "healthy" }],
    },
  ],
};
const source = {
  id: "test",
  label: "Test",
  produces: ["timeseries"],
  defaultQuery: () => ({}),
  describeQuery: () => "",
  useQueryData: ({ query }: { query: Record<string, unknown> }) =>
    query.fails === true
      ? staticRead({ state: "error", error: new Error("The stream is gone") })
      : staticRead({ state: "ready", data: FRAMES[String(query.frames)] ?? [] }),
} as unknown as DashboardDataSourceMetadata;
const dataSources = new Map<string, RegisteredDataSource>([
  ["test", { metadata: source, Editor: () => null }],
]);

const panel = ({
  type,
  h = 10,
  queries = [],
  options = {},
}: {
  type: string;
  h?: number;
  queries?: Array<Record<string, unknown>>;
  options?: Record<string, unknown>;
}): Panel => ({
  id: "p",
  type: `dashboards.${type}`,
  title: "Panel",
  gridPos: { x: 0, y: 0, w: 12, h },
  queries: queries.map((query, i) => ({
    refId: String.fromCodePoint(65 + i),
    dataSourceId: "test",
    query,
    hidden: false,
  })),
  options,
});

async function show({ panel: shown, editing = false }: { panel: Panel; editing?: boolean }) {
  const view = await renderPlugin({
    ui: (
      <DashboardGrid
        panels={[shown]}
        systemId="s1"
        timeRange={{ from: new Date(0), to: new Date(1000) }}
        dataSources={dataSources}
        visualizations={visualizations}
        widgets={new Map()}
        editing={editing}
        onView={() => {}}
      />
    ),
  });
  await view.findByText("Panel");
  const cell = view.container.querySelector<HTMLElement>("[data-panel-id=p]");
  if (!cell) throw new Error("no panel");
  return { view, cell };
}

describe("panels in one column on a phone (DEF-12)", () => {
  it("a text, status or number panel is no taller than its content", async () => {
    const cases = [
      panel({ type: "text", options: { markdown: "One line" } }),
      panel({ type: "status", queries: [{ frames: "checks" }] }),
      panel({ type: "stat", queries: [{ frames: "number" }] }),
    ];
    for (const shown of cases) {
      const { cell } = await show({ panel: shown });
      expect(cell.style.height).toBe("");
      expect(cell.firstElementChild?.className.split(" ")).not.toContain("h-full");
      // What is set is the height of the content, far below 10 rows (372 px).
      for (const el of cell.querySelectorAll<HTMLElement>("[style*=height]")) {
        if (el.style.height) expect(Number.parseFloat(el.style.height)).toBeLessThan(130);
      }
      cleanup();
    }
  });

  it("a chart keeps its height, and at least six rows", async () => {
    const chart = await show({ panel: panel({ type: "timeseries" }) });
    expect(chart.cell.style.height).toBe(`${panelPixelHeight(10)}px`);
    cleanup();
    const low = await show({ panel: panel({ type: "timeseries", h: 3 }) });
    expect(low.cell.style.height).toBe(`${panelPixelHeight(6)}px`);
  });

  it("says that panels cannot be moved here, only while editing", async () => {
    const text = panel({ type: "text", options: { markdown: "One line" } });
    const viewing = await show({ panel: text });
    expect(viewing.view.queryByText(/use a wider screen/)).toBeNull();
    cleanup();
    const editing = await show({ panel: text, editing: true });
    expect(editing.view.getByText(/use a wider screen/)).toBeTruthy();
  });
});

describe("a panel that is not complete says so", () => {
  it("names the query that is missing from the drawing", async () => {
    const { view } = await show({
      panel: panel({ type: "stat", queries: [{ frames: "number" }, { fails: true }] }),
    });
    expect(await view.findByText("Could not load query B.")).toBeTruthy();
  });

  it("tells a failure from no data", async () => {
    const failed = await show({ panel: panel({ type: "stat", queries: [{ fails: true }] }) });
    expect((await failed.view.findByRole("alert")).textContent).toContain(
      "Could not load this panel.",
    );
    expect(failed.view.getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(failed.view.queryByText("No data")).toBeNull();
    cleanup();
    const empty = await show({ panel: panel({ type: "stat", queries: [{ frames: "none" }] }) });
    expect(await empty.view.findByText("No data")).toBeTruthy();
  });
});

describe("PanelViewDialog", () => {
  const open = (type: string, frames: string) =>
    renderPlugin({
      ui: (
        <PanelViewDialog
          panel={panel({ type, queries: [{ frames }] })}
          onClose={() => {}}
          systemId="s1"
          timeRange={{ from: new Date(0), to: new Date(1) }}
          dataSources={dataSources}
          visualizations={visualizations}
        />
      ),
    });

  it("is the panel's card: no second border inside the dialog", async () => {
    const view = await open("status", "checks");
    const dialog = await view.findByRole("dialog");
    expect(await view.findByText("api")).toBeTruthy();
    // The panel's own box, not the tile of one check inside it.
    const cards = [...dialog.querySelectorAll("*")]
      .map((el) => (el.getAttribute("class") ?? "").split(" "))
      .filter((classes) => classes.includes("border") && classes.includes("bg-card"));
    expect(cards).toEqual([]);
  });

  it("is as tall as a status panel's rows, and fills the screen for a chart", async () => {
    // Regression: one row stood in a dialog as tall as the screen.
    expect((await (await open("status", "checks")).findByRole("dialog")).className.split(" ")).not.toContain("h-[85dvh]");
    cleanup();
    expect((await (await open("timeseries", "number")).findByRole("dialog")).className.split(" ")).toContain("h-[85dvh]");
  });
});
