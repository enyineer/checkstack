import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { countLabel } from "@checkstack/common";
import { CategoryRibbon } from "./CategoryRibbon";
import { MultiSeriesChart } from "./MultiSeriesChart";
import { Sparkline } from "./Sparkline";
import { StackedTimeline } from "./StackedTimeline";
import { TimeSeriesChart } from "./TimeSeriesChart";
import { HeartbeatStrip } from "../status/HeartbeatStrip";
import type { HeartbeatBucket } from "../status/HeartbeatStrip.logic";

/**
 * Guard: a chart draws its data or says "No data", at every size and with any
 * number of points, and never paints outside its box.
 */
const originalGetRect = Element.prototype.getBoundingClientRect;
function mockWidth(width: number) {
  Element.prototype.getBoundingClientRect = function () {
    return { ...originalGetRect.call(this), width, left: 0, right: width };
  };
}
afterEach(() => {
  cleanup();
  Element.prototype.getBoundingClientRect = originalGetRect;
});

const COUNTS = [0, 1, 7, 1000];
const WIDTHS = [240, 960];
const T0 = Date.UTC(2026, 5, 15);
const MIN = 60_000;

const num = (el: Element, name: string) => Number(el.getAttribute(name));

/** The horizontal extents of every data mark in an svg, in its own units. */
function marks(svg: SVGElement): Array<{ x0: number; x1: number }> {
  const out: Array<{ x0: number; x1: number }> = [];
  for (const rect of svg.querySelectorAll("rect")) {
    if (rect.closest("defs, clipPath")) continue;
    out.push({ x0: num(rect, "x"), x1: num(rect, "x") + num(rect, "width") });
  }
  for (const circle of svg.querySelectorAll("circle")) {
    out.push({ x0: num(circle, "cx") - 3, x1: num(circle, "cx") + 3 });
  }
  const lines = [...svg.querySelectorAll("polyline")].map((p) => p.getAttribute("points") ?? "");
  const paths = [...svg.querySelectorAll("g[clip-path] path")].map((p) => p.getAttribute("d") ?? "");
  for (const text of [...lines, ...paths]) {
    const xs = [...text.matchAll(/(-?[\d.]+),-?[\d.]+/g)].map((m) => Number(m[1]));
    if (xs.length > 1) out.push({ x0: Math.min(...xs), x1: Math.max(...xs) });
  }
  return out;
}

const charts: Record<string, (n: number) => React.ReactElement> = {
  MultiSeriesChart: (n) => (
    <MultiSeriesChart
      series={[
        {
          id: "a",
          label: "a",
          color: "red",
          points: Array.from({ length: n }, (_, i) => ({ x: T0 + i * MIN, y: i % 9 })),
        },
      ]}
      from={T0}
      to={T0 + 1000 * MIN}
    />
  ),
  TimeSeriesChart: (n) => (
    <TimeSeriesChart
      primary={{
        id: "a",
        label: "a",
        points: Array.from({ length: n }, (_, i) => ({ x: T0 + i * MIN, y: i % 9 })),
      }}
      height={160}
    />
  ),
  StackedTimeline: (n) => (
    <StackedTimeline
      unit="run"
      ariaLabel="runs"
      buckets={Array.from({ length: n }, (_, i) => ({
        start: T0 + i * MIN,
        end: T0 + (i + 1) * MIN,
        counts: { success: 3, danger: i === 500 ? 1 : 0 },
      }))}
    />
  ),
  CategoryRibbon: (n) => (
    <CategoryRibbon
      highlightCategory="1.0"
      cells={Array.from({ length: n }, (_, i) => ({
        id: String(i),
        category: i === 500 ? "2.0" : "1.0",
        label: String(i),
      }))}
    />
  ),
};

describe("a chart always draws something, inside its box", () => {
  for (const [name, chart] of Object.entries(charts)) {
    for (const width of WIDTHS) {
      for (const n of COUNTS) {
        it(`${name}: ${countLabel({ count: n, singular: "point" })} at ${width}px`, () => {
          mockWidth(width);
          const { container } = render(chart(n));
          if (n === 0) {
            expect(container.textContent).toContain("No data");
            return;
          }
          const svg = container.querySelector("svg");
          expect(svg).not.toBeNull();
          const drawn = marks(svg as SVGElement);
          expect(drawn.length).toBeGreaterThan(0);
          for (const { x0, x1 } of drawn) {
            expect(x1 - x0).toBeGreaterThan(0);
            expect(x0).toBeGreaterThanOrEqual(-3);
            expect(x1).toBeLessThanOrEqual(width + 3);
          }
        });
      }
    }
  }

  it("Sparkline draws one point as a dot and many as a line", () => {
    const one = render(<Sparkline values={[4]} ariaLabel="x" />);
    expect(one.container.querySelectorAll("circle")).toHaveLength(1);
    const many = render(<Sparkline values={Array.from({ length: 1000 }, (_, i) => i)} ariaLabel="x" />);
    expect(many.container.querySelectorAll("polyline")).toHaveLength(1);
  });
});

describe("merging keeps what matters", () => {
  it("a changed value stays visible among a thousand", () => {
    mockWidth(240);
    const { container } = render(charts.CategoryRibbon(1000));
    const changed = [...container.querySelectorAll("rect")].filter((r) =>
      r.getAttribute("fill")?.includes("--status-warn"),
    );
    expect(changed).toHaveLength(1);
    expect(changed[0].textContent).toContain("2.0");
  });
});

describe("HeartbeatStrip", () => {
  const buckets = (n: number): HeartbeatBucket[] =>
    Array.from({ length: n }, (_, i) => ({
      status: i === Math.floor(n / 2) ? "down" : "up",
      start: new Date(T0 + i * MIN),
      end: new Date(T0 + (i + 1) * MIN),
    }));

  for (const n of [0, 1, 90, 1000]) {
    it(`shows ${n} buckets in 240px`, () => {
      mockWidth(240);
      const { container } = render(<HeartbeatStrip buckets={buckets(n)} ariaLabel="24 h" />);
      if (n === 0) {
        expect(container.textContent).toContain("No data");
        return;
      }
      const ticks = container.querySelectorAll("[data-status]");
      expect(ticks.length).toBeGreaterThan(0);
      // Room for every tick beside its 1px gap.
      expect((240 - (ticks.length - 1)) / ticks.length).toBeGreaterThanOrEqual(1.9);
      expect(container.querySelectorAll('[data-status="down"]')).toHaveLength(1);
    });
  }

  it("opens the failed bucket of a merged tick", () => {
    mockWidth(240);
    const open = mock((_index: number) => {});
    const { container } = render(
      <HeartbeatStrip buckets={buckets(1000)} ariaLabel="24 h" onBucketClick={open} />,
    );
    fireEvent.click(container.querySelector('button[data-status="down"]')!);
    expect(open).toHaveBeenCalledWith(500);
  });
});

describe("chart sources", () => {
  it("never stretches rounded shapes", async () => {
    const root = new URL("../../../../../", import.meta.url).pathname;
    const files = [
      ...new Bun.Glob("{core,plugins}/*/{src,stories}/**/*.tsx").scanSync({ cwd: root }),
    ].filter((file) => !file.includes(".test."));
    expect(files.length).toBeGreaterThan(500);
    const offenders = files.filter((file) => {
      const source = readFileSync(`${root}${file}`, "utf8");
      return /preserveAspectRatio=["{]+["']?none/.test(source) && /\brx=/.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it("never centers scrolling content in a way that cuts its start", () => {
    const root = new URL("../../../../../", import.meta.url).pathname;
    const files = [
      ...new Bun.Glob("{core,plugins}/*/src/**/*.tsx").scanSync({ cwd: root }),
    ].filter((file) => !file.includes(".test."));
    const offenders = files.flatMap((file) =>
      [...readFileSync(`${root}${file}`, "utf8").matchAll(/["'`]([^"'`\n]*)["'`]/g)]
        .map((m) => m[1].split(/\s+/))
        .filter(
          (classes) =>
            classes.includes("flex-col") &&
            classes.includes("justify-center") &&
            classes.some((c) => /^overflow-(y-)?(auto|scroll)$/.test(c)),
        )
        .map(() => file),
    );
    expect(offenders).toEqual([]);
  });
});
