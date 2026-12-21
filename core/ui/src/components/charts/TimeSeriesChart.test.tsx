import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, beforeAll, afterAll } from "bun:test";
import { setClockPreference } from "../../formatting/clock";
import { render } from "@testing-library/react";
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
    expect(container.querySelectorAll("polyline").length).toBe(1);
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
            { x: 3000, y: 7 },
            { x: 4000, y: 8 },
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
});
