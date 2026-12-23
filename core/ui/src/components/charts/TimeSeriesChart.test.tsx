import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, beforeAll, afterAll } from "bun:test";
import { setClockPreference } from "../../formatting/clock";
import { fireEvent, render } from "@testing-library/react";
import { TimeSeriesChart, type TimeSeries } from "./TimeSeriesChart";

// These assertions are about the 24-hour rendering; the locale-driven default is covered in clock.test.ts.
beforeAll(() => setClockPreference("24h"));
afterAll(() => setClockPreference(undefined));

const primary: TimeSeries = {
  id: "p50",
  label: "p50",
  points: [
    { x: 1_000, y: 10 },
    { x: 2_000, y: 20 },
    { x: 3_000, y: 15 },
  ],
};

/**
 * happy-dom has no layout engine: `getBoundingClientRect` reports width 0 by
 * default. Patch it per-test to simulate a real measured container.
 */
const originalGetRect = Element.prototype.getBoundingClientRect;

function mockContainerWidth(width: number) {
  Element.prototype.getBoundingClientRect = function () {
    return {
      ...originalGetRect.call(this),
      width,
      left: 0,
      right: width,
    };
  };
}

afterEach(() => {
  Element.prototype.getBoundingClientRect = originalGetRect;
});

describe("TimeSeriesChart", () => {
  it("draws the viewBox at the container's real pixel width (no stretching)", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="test chart" />,
    );
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    // 1 viewBox unit = 1 CSS px: a 600px container gets a 600-unit viewBox,
    // so axis text is never scaled non-uniformly.
    expect(svg?.getAttribute("viewBox")).toBe("0 0 600 192");
    expect(svg?.getAttribute("width")).toBe("100%");
  });

  it("keeps the vertical scale 1:1 - viewBox and SVG height always equal the height prop", () => {
    mockContainerWidth(600);
    const { container, rerender } = render(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="test chart" />,
    );
    const svg = () => container.querySelector("svg");
    expect(svg()?.getAttribute("height")).toBe("192");
    expect(svg()?.getAttribute("viewBox")).toBe("0 0 600 192");
    // A changed height prop must update the viewBox and the rendered height
    // in the same pass, so the two can never disagree (no vertical stretch).
    rerender(
      <TimeSeriesChart primary={primary} height={260} ariaLabel="test chart" />,
    );
    expect(svg()?.getAttribute("height")).toBe("260");
    expect(svg()?.getAttribute("viewBox")).toBe("0 0 600 260");
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.style.height).toBe("260px");
  });

  it("renders y-axis tick labels once measured", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="test chart" />,
    );
    expect(container.querySelectorAll("text").length).toBeGreaterThan(0);
  });

  it("reserves the height but defers the SVG until the width is known", () => {
    // No mock: happy-dom reports width 0, i.e. "not measured yet".
    const { container } = render(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="test chart" />,
    );
    expect(container.querySelector("svg")).toBeNull();
    const wrapper = container.firstElementChild as HTMLElement;
    // The wrapper still occupies the chart's final height, so the SVG
    // appearing after measurement causes no layout shift.
    expect(wrapper.style.height).toBe("192px");
  });

  it("measures and renders when data arrives after an initial no-data render", () => {
    mockContainerWidth(500);
    const { container, rerender } = render(
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50", points: [] }}
        height={192}
        ariaLabel="test chart"
      />,
    );
    // No plot wrapper exists yet, so nothing was measured.
    expect(container.querySelector("svg")).toBeNull();
    rerender(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="test chart" />,
    );
    // The wrapper mounted later than the hook; the callback ref must still
    // arm the measurement and render the SVG at the real width.
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe(
      "0 0 500 192",
    );
  });

  it("still shows the no-data state without any measurement", () => {
    const { container, getByText } = render(
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50", points: [] }}
        height={192}
      />,
    );
    expect(getByText(/no data/i)).toBeTruthy();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("draws round y ticks and a time axis", () => {
    mockContainerWidth(600);
    const hour = 3_600_000;
    const start = new Date(2026, 5, 15, 8, 20).getTime();
    const series: TimeSeries = {
      id: "p50",
      label: "p50",
      points: [
        { x: start, y: 12 },
        { x: start + 3 * hour, y: 147 },
        { x: start + 6 * hour, y: 285 },
      ],
    };
    const { container } = render(
      <TimeSeriesChart primary={series} height={192} ariaLabel="axis" />,
    );
    const labels = [...container.querySelectorAll("text")].map(
      (t) => t.textContent,
    );
    // y ticks are round numbers, not 147 / 221 / 285.
    expect(labels).toContain("0");
    expect(labels).toContain("100");
    expect(labels).toContain("300");
    // x ticks sit on round local times.
    expect(labels.some((l) => /^\d\d:00$/.test(l ?? ""))).toBe(true);
  });

  it("draws a lone point as a dot instead of nothing", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart
        primary={{ id: "p50", label: "p50", points: [{ x: 1000, y: 5 }] }}
        height={192}
        ariaLabel="single"
      />,
    );
    expect(container.querySelectorAll("circle").length).toBe(1);
  });

  it("draws a point isolated by gaps as a dot", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart
        primary={{
          id: "p50",
          label: "p50",
          points: [
            { x: 1000, y: 5 },
            { x: 2000, y: null },
            { x: 9000, y: 7 },
            { x: 10_000, y: 8 },
            { x: 11_000, y: 8 },
          ],
        }}
        height={192}
        ariaLabel="gaps"
      />,
    );
    expect(container.querySelectorAll("circle").length).toBe(1);
  });

  it("shows a legend only when there is more than one series", () => {
    mockContainerWidth(600);
    const one = render(
      <TimeSeriesChart primary={primary} height={192} ariaLabel="one" />,
    );
    expect(one.container.querySelector("ul")).toBeNull();
    const two = render(
      <TimeSeriesChart
        primary={primary}
        secondary={{ ...primary, id: "p95", label: "p95 latency" }}
        height={192}
        ariaLabel="two"
      />,
    );
    expect(two.container.querySelector("ul")?.textContent).toContain(
      "p95 latency",
    );
  });

  it("uses the caller's formatter for tick labels", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart
        primary={primary}
        height={192}
        ariaLabel="fmt"
        formatY={(v) => `${v}ms`}
      />,
    );
    const labels = [...container.querySelectorAll("text")].map(
      (t) => t.textContent,
    );
    expect(labels.some((l) => l?.endsWith("ms"))).toBe(true);
  });

  it("closes the area at zero when the values cross it", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart
        primary={{
          id: "d",
          label: "delta",
          points: [-5, 5, -5, 5].map((y, i) => ({ x: i * 1000, y })),
        }}
        height={192}
        ariaLabel="crossing"
      />,
    );
    const zero = [...container.querySelectorAll("text")].find((t) => t.textContent === "0");
    const zeroY = Number(zero?.getAttribute("y")) - 3;
    const fill = [...container.querySelectorAll("path, polygon")]
      .map((el) => el.getAttribute("d") ?? el.getAttribute("points") ?? "")
      .find((d) => d.length > 0);
    const ys = [...(fill ?? "").matchAll(/[\d.-]+,([\d.-]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys.map((y) => Math.abs(y - zeroY)))).toBeLessThan(0.6);
    // The far edge of the plot is reached by data only, never by the closing line.
    expect(ys.filter((y) => Math.abs(y - Math.max(...ys)) < 0.1).length).toBeLessThanOrEqual(2);
  });

  it("writes the target label beside the last points, never on them", () => {
    for (const last of [99.7, 99.8, 99.9, 99.95, 100]) {
      mockContainerWidth(600);
      const { container, unmount } = render(
        <TimeSeriesChart
          primary={{
            id: "a",
            label: "availability",
            points: Array.from({ length: 30 }, (_, i) => ({ x: i * 1000, y: i < 20 ? 99.2 : last })),
          }}
          referenceLine={{ value: 99.9, label: "Target 99.9%", tone: "danger" }}
          zeroFloor={false}
          maxValue={100}
          height={192}
          ariaLabel="slo"
        />,
      );
      const label = container.querySelector("[data-threshold-label]");
      expect(label).not.toBeNull();
      const x = Number(label?.getAttribute("x"));
      const y = Number(label?.getAttribute("y"));
      const width = (label?.textContent ?? "").length * 5.8;
      const left = label?.getAttribute("text-anchor") === "end" ? x - width : x;
      const points = [...container.querySelectorAll("polyline")].flatMap((p) =>
        (p.getAttribute("points") ?? "").split(" ").map((pt) => pt.split(",").map(Number)),
      );
      const hit = points.filter(
        ([px, py]) => px >= left && px <= left + width && py >= y - 9 && py <= y + 2,
      );
      expect(hit).toEqual([]);
      unmount();
    }
  });

  it("shows p50 and p95 with the same color and dash in line, legend and tooltip", () => {
    mockContainerWidth(600);
    const { container } = render(
      <TimeSeriesChart
        primary={primary}
        secondary={{ ...primary, id: "p95", label: "p95" }}
        height={192}
        ariaLabel="both"
      />,
    );
    const plot = [...container.querySelectorAll("svg")].find((s) => s.getAttribute("role") === "img");
    fireEvent.mouseMove(plot!.parentElement!, { clientX: 300, clientY: 50 });
    const swatches = [...container.querySelectorAll('[data-swatch="line"] line')].map((l) => [
      l.getAttribute("stroke"),
      l.getAttribute("stroke-dasharray"),
    ]);
    const drawn = [...container.querySelectorAll("polyline")]
      .map((l) => [l.getAttribute("stroke"), l.getAttribute("stroke-dasharray")])
      .toReversed();
    expect(swatches).toHaveLength(4);
    expect(swatches.slice(0, 2)).toEqual(swatches.slice(2));
    expect(drawn).toEqual(swatches.slice(0, 2));
  });
});
