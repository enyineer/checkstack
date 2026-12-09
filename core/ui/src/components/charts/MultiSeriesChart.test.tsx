import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { MultiSeriesChart, type PlotSeries } from "./MultiSeriesChart";
import { SeriesLegend } from "./SeriesLegend";

const originalGetRect = Element.prototype.getBoundingClientRect;
function mockWidth(width: number) {
  Element.prototype.getBoundingClientRect = function () {
    return { ...originalGetRect.call(this), width, left: 0, right: width };
  };
}
afterEach(() => {
  Element.prototype.getBoundingClientRect = originalGetRect;
});

const FROM = Date.UTC(2026, 5, 15, 0, 0);
const HOUR = 3_600_000;

function make({ id, n, base }: { id: string; n: number; base: number }): PlotSeries {
  return {
    id,
    label: `Series ${id}`,
    color: "hsl(var(--chart-1))",
    points: Array.from({ length: n }, (_, i) => ({
      x: FROM + (i * 24 * HOUR) / n,
      y: base + (i % 13),
    })),
  };
}

describe("MultiSeriesChart", () => {
  it("draws one path per series however many points it has", () => {
    mockWidth(600);
    const { container } = render(
      <MultiSeriesChart
        series={[make({ id: "a", n: 20_000, base: 10 }), make({ id: "b", n: 20_000, base: 30 })]}
        from={FROM}
        to={FROM + 24 * HOUR}
        height={220}
      />,
    );
    const seriesPaths = container.querySelectorAll("g[clip-path] g path");
    expect(seriesPaths.length).toBe(2);
    // Decimated: far fewer vertices than 20k points.
    const d = seriesPaths[0].getAttribute("d") ?? "";
    expect(d.split("L").length).toBeLessThan(2500);
    expect(container.querySelectorAll("circle").length).toBe(0);
  });

  it("uses round y ticks and round time ticks", () => {
    mockWidth(600);
    const { container } = render(
      <MultiSeriesChart
        series={[make({ id: "a", n: 50, base: 55 })]}
        from={FROM}
        to={FROM + 24 * HOUR}
        formatY={(v) => `${v} ms`}
      />,
    );
    const labels = [...container.querySelectorAll("text")].map((t) => t.textContent ?? "");
    const yLabels = labels.filter((l) => l.endsWith(" ms")).map((l) => Number.parseFloat(l));
    expect(yLabels.length).toBeGreaterThan(2);
    for (const v of yLabels) expect(v % 5).toBe(0);
    for (const l of labels.filter((x) => /^\d\d:\d\d$/.test(x))) {
      expect(["00", "30"]).toContain(l.slice(3));
    }
  });

  it("shows a crosshair tooltip listing series sorted by value", () => {
    mockWidth(600);
    const { container, getByText } = render(
      <MultiSeriesChart
        series={[make({ id: "low", n: 24, base: 5 }), make({ id: "high", n: 24, base: 500 })]}
        from={FROM}
        to={FROM + 24 * HOUR}
      />,
    );
    const wrapper = container.firstElementChild as HTMLElement;
    fireEvent.mouseMove(wrapper, { clientX: 300, clientY: 50 });
    const high = getByText("Series high");
    const low = getByText("Series low");
    expect(
      high.compareDocumentPosition(low) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.mouseLeave(wrapper);
    expect(container.textContent).not.toContain("Series high");
  });

  it("selects a time range by dragging", () => {
    mockWidth(600);
    const picked: Array<{ from: number; to: number }> = [];
    const { container } = render(
      <MultiSeriesChart
        series={[make({ id: "a", n: 24, base: 5 })]}
        from={FROM}
        to={FROM + 24 * HOUR}
        onRangeSelect={(r) => picked.push(r)}
      />,
    );
    const wrapper = container.firstElementChild as HTMLElement;
    fireEvent.mouseDown(wrapper, { clientX: 200, button: 0 });
    fireEvent.mouseMove(wrapper, { clientX: 400 });
    fireEvent.mouseUp(wrapper);
    expect(picked.length).toBe(1);
    expect(picked[0].to).toBeGreaterThan(picked[0].from);
  });

  it("renders bars as a single path per series", () => {
    mockWidth(600);
    const { container } = render(
      <MultiSeriesChart
        kind="bars"
        stacked
        bucketMs={HOUR}
        series={[make({ id: "a", n: 24, base: 5 }), make({ id: "b", n: 24, base: 9 })]}
        from={FROM}
        to={FROM + 24 * HOUR}
      />,
    );
    expect(container.querySelectorAll("g[clip-path] g path").length).toBe(2);
    expect(container.querySelectorAll("rect").length).toBeLessThan(5);
  });

  it("shows no-data when there is nothing to plot", () => {
    mockWidth(600);
    const { getByText } = render(
      <MultiSeriesChart series={[]} from={FROM} to={FROM + HOUR} />,
    );
    expect(getByText("No data")).toBeTruthy();
  });
});

describe("SeriesLegend", () => {
  const items = [
    { id: "a", label: "Alpha", color: "red" },
    { id: "b", label: "Beta", color: "blue", dash: "6 3", values: ["1", "2", "3"] },
  ];

  it("is made of buttons with aria-pressed, operable by keyboard activation", () => {
    const calls: Array<{ id: string; isolate: boolean }> = [];
    const { getAllByRole } = render(
      <SeriesLegend
        items={items}
        hidden={new Set(["b"])}
        onToggle={(c) => calls.push(c)}
        valueColumns={["Mean", "Max", "Last"]}
      />,
    );
    const buttons = getAllByRole("button");
    expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
    expect(buttons[1].getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1], { shiftKey: true });
    expect(calls).toEqual([
      { id: "a", isolate: true },
      { id: "b", isolate: false },
    ]);
  });

  it("offers Show all only while something is hidden", () => {
    let shown = 0;
    const { queryByText, rerender, getByText } = render(
      <SeriesLegend items={items} hidden={new Set()} onToggle={() => {}} onShowAll={() => (shown += 1)} />,
    );
    expect(queryByText(/Show all/)).toBeNull();
    rerender(
      <SeriesLegend items={items} hidden={new Set(["a"])} onToggle={() => {}} onShowAll={() => (shown += 1)} />,
    );
    fireEvent.click(getByText(/Show all 2 series/));
    expect(shown).toBe(1);
  });
});
