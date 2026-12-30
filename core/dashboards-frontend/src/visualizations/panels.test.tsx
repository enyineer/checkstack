import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { TimeSeries, VisualizationProps } from "@checkstack/dashboards-common";
import { BarGaugeViz, barGaugeRowHeight } from "./BarGaugeViz";
import { GaugeViz } from "./GaugeViz";
import { LogsViz } from "./LogsViz";
import { StatViz } from "./StatViz";
import { StatusViz } from "./StatusViz";
import { TableViz } from "./TableViz";
import { TimeSeriesViz } from "./TimeSeriesViz";

const originalGetRect = Element.prototype.getBoundingClientRect;
afterEach(() => {
  cleanup();
  Element.prototype.getBoundingClientRect = originalGetRect;
});

const NOW = Date.UTC(2026, 5, 15, 12);
const MIN = 60_000;

/** `n` regions, as a metric split by a label delivers them. */
function regions(n: number, otherCount?: number): TimeSeries[] {
  const points = Array.from({ length: 60 }, (_, i) => ({ t: NOW - i * MIN, v: i })).toReversed();
  return [
    ...Array.from({ length: n }, (_, i) => ({
      id: `r${i}`,
      name: `region=eu-${i}`,
      points,
    })),
    ...(otherCount === undefined
      ? []
      : [{ id: "other", name: `Other (${otherCount})`, points, otherCount }]),
  ];
}

function show(
  Viz: React.FC<VisualizationProps>,
  { series, height = 300, options = {} }: { series: TimeSeries[]; height?: number; options?: object },
) {
  Element.prototype.getBoundingClientRect = function () {
    return { ...originalGetRect.call(this), width: 500, left: 0, right: 500 };
  };
  const props = {
    frames: [{ kind: "timeseries", series }],
    options,
    width: 500,
    height,
    timeRange: { from: new Date(NOW - 60 * MIN), to: new Date(NOW) },
  } as unknown as VisualizationProps;
  return render(<Viz {...props} />).container;
}

describe("a panel never leaves series out without saying so", () => {
  for (const [name, Viz] of Object.entries({ TimeSeriesViz, StatViz, GaugeViz, BarGaugeViz, TableViz })) {
    it(`${name} counts what is in Other`, () => {
      const container = show(Viz, { series: regions(6, 5) });
      expect(container.textContent).toContain("6 of 11 shown, the rest is in Other");
    });
  }

  for (const [name, Viz] of Object.entries({ TimeSeriesViz, StatViz, GaugeViz, BarGaugeViz })) {
    it(`${name} names every series, also when two queries use the same id`, () => {
      const [one] = regions(1);
      const container = show(Viz, {
        series: [
          { ...one, id: "throughput", name: "Checkout" },
          { ...one, id: "throughput", name: "Cart" },
        ],
      });
      expect(container.textContent).toContain("Checkout");
      expect(container.textContent).toContain("Cart");
    });
  }

  it("StatViz and GaugeViz count what had no room", () => {
    expect(show(StatViz, { series: regions(20) }).textContent).toContain("12 of 20 shown");
    expect(show(GaugeViz, { series: regions(20) }).textContent).toContain("8 of 20 shown");
  });

  it("TimeSeriesViz counts hidden legend rows and drops the shared label key", () => {
    const container = show(TimeSeriesViz, { series: regions(10), height: 160 });
    expect(container.textContent).toContain("eu-0");
    expect(container.textContent).not.toContain("region=");
    const rows = container.querySelectorAll("[aria-pressed]").length;
    expect(container.textContent).toContain(`+${10 - rows} more`);
  });
});

describe("a status with its own word", () => {
  const props = {
    frames: [
      {
        kind: "table",
        columns: [
          { key: "slo", label: "SLO", type: "string" },
          { key: "status", label: "Status", type: "status", labelKey: "statusText" },
        ],
        rows: [{ slo: "Checkout", status: "degraded", statusText: "SLO missed" }],
      },
    ],
    options: {},
    width: 500,
    height: 300,
    timeRange: { from: new Date(NOW - MIN), to: new Date(NOW) },
  } as unknown as VisualizationProps;

  for (const [name, Viz] of Object.entries({ TableViz, StatusViz })) {
    it(`${name} says the word of the row, with the sign of the status`, () => {
      const { container } = render(<Viz {...props} />);
      expect(container.textContent).toContain("SLO missed");
      expect(container.textContent).not.toContain("Degraded");
      expect(container.querySelector("svg")).not.toBeNull();
    });
  }
});

describe("LogsViz", () => {
  it("shows the frame's notice and the attributes that were cut", () => {
    const props = {
      frames: [
        {
          kind: "logs",
          entries: [
            { id: "1", ts: NOW, level: "info", message: "hello", attributes: { a: "1" }, omittedAttributes: 5 },
          ],
          notice: "Newest 1 lines shown, there are older ones.",
        },
      ],
      options: {},
      width: 500,
      height: 300,
      timeRange: { from: new Date(NOW - MIN), to: new Date(NOW) },
    } as unknown as VisualizationProps;
    const { container, getByRole } = render(<LogsViz {...props} />);
    expect(container.textContent).toContain("there are older ones");
    fireEvent.click(getByRole("button"));
    expect(container.textContent).toContain("+5 more attributes");
  });
});

describe("BarGaugeViz rows", () => {
  it("fill the panel with their gaps, not more", () => {
    for (const count of [1, 5, 8]) {
      const row = barGaugeRowHeight({ height: 300, count });
      expect(row * count + 6 * (count - 1)).toBeLessThanOrEqual(300);
    }
  });

  it("scroll from the first one when they do not fit", () => {
    const container = show(BarGaugeViz, { series: regions(12), height: 120 });
    const scroller = container.querySelector(".overflow-auto");
    expect(scroller?.className).not.toContain("justify-center");
    // Auto margins collapse to zero when the content is taller, so the first
    // row starts at the top of the scroller.
    expect(scroller?.firstElementChild?.className).toContain("my-auto");
    expect(scroller?.firstElementChild?.children).toHaveLength(12);
    // Keyboard users scroll it too; a panel that fits adds no tab stop.
    expect(scroller?.getAttribute("tabindex")).toBe("0");
    const fits = show(BarGaugeViz, { series: regions(3), height: 300 });
    expect(fits.querySelector(".overflow-auto")?.hasAttribute("tabindex")).toBe(false);
  });
});

describe("StatusViz with problems only", () => {
  const options = { problemsOnly: true };

  it('says "No status data", not "All clear", when nothing was checked', () => {
    const container = show(StatusViz, { series: [], options });
    expect(container.textContent).toContain("No status data");
    expect(container.textContent).not.toContain("All clear");
  });

  it('says "All clear" when every checked item is healthy', () => {
    const container = show(StatusViz, {
      series: [{ id: "a", name: "errors", points: [{ t: NOW, v: 0 }] }],
      options,
    });
    expect(container.textContent).toContain("All clear");
  });
});
