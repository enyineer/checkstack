import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { StackedTimeline, bucketAxisLabels, formatBucketSpan } from "./StackedTimeline";
import type { StackedBucket } from "./chart-math";

const HOUR = 3_600_000;
const start = new Date(2026, 5, 15, 10, 0).getTime();

describe("formatBucketSpan", () => {
  const utc = { preference: "utc" };
  const at = Date.UTC(2026, 5, 15, 10, 0);

  it("shows a time span with its zone within one day", () => {
    const text = formatBucketSpan({ start: at, end: at + HOUR, ...utc });
    expect(text).toMatch(/^Jun 15, 10:00.* to 11:00.* UTC$/);
    expect(text).not.toContain("–");
  });

  it("includes both dates when a short bucket crosses midnight", () => {
    const late = Date.UTC(2026, 5, 15, 23, 30);
    expect(formatBucketSpan({ start: late, end: late + HOUR, ...utc })).toMatch(
      /^Jun 15, .* to Jun 16, .* UTC$/,
    );
  });

  it("shows dates only for day-long buckets, in the display zone", () => {
    const day = Date.UTC(2026, 5, 15);
    expect(formatBucketSpan({ start: day, end: day + 24 * HOUR, ...utc })).toBe("Jun 15");
    expect(formatBucketSpan({ start: day, end: day + 48 * HOUR, ...utc })).toBe(
      "Jun 15 - Jun 16",
    );
    // The same instant is still June 14 in New York.
    expect(
      formatBucketSpan({ start: day, end: day + 24 * HOUR, preference: "America/New_York" }),
    ).toBe("Jun 14 - Jun 15");
  });
});

describe("StackedTimeline axis and scale", () => {
  const bars = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ start: start + i * HOUR, end: start + (i + 1) * HOUR }));

  it("drops the middle label where it has no room", () => {
    const labels = (width: number) =>
      bucketAxisLabels({ bars: bars(9), width, preference: "utc" });
    expect(labels(240)).toHaveLength(2);
    expect(labels(720)).toHaveLength(3);
  });

  it("shows the dates when the window crosses a day", () => {
    const labels = bucketAxisLabels({ bars: bars(30), width: 720, preference: "utc" });
    for (const label of labels) expect(label).toMatch(/^Jun 1[5-7], /);
  });

  it("names the highest bar in its unit", () => {
    const { getByText } = render(
      <StackedTimeline
        unit="line"
        ariaLabel="volume"
        buckets={bars(2).map((bar, i) => ({ ...bar, counts: { success: i === 0 ? 1200 : 3 } }))}
      />,
    );
    expect(getByText(/Highest: 1,?200 lines/)).toBeTruthy();
  });
});

describe("StackedTimeline legend", () => {
  const bucket = (i: number, counts: StackedBucket["counts"]) => ({
    start: start + i * HOUR,
    end: start + (i + 1) * HOUR,
    counts,
  });

  it("lists only the layers present, when there is more than one", () => {
    const { container } = render(
      <StackedTimeline unit="run"
        ariaLabel="status"
        buckets={[bucket(0, { success: 5, danger: 1 }), bucket(1, { success: 6 })]}
      />,
    );
    const items = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["Passed", "Failed"]);
  });

  it("omits the legend for a single layer or when disabled", () => {
    const single = render(
      <StackedTimeline unit="run" ariaLabel="status" buckets={[bucket(0, { success: 5 })]} />,
    );
    expect(single.container.querySelector("ul")).toBeNull();
    const off = render(
      <StackedTimeline unit="run"
        ariaLabel="status"
        showLegend={false}
        buckets={[bucket(0, { success: 5, danger: 1 })]}
      />,
    );
    expect(off.container.querySelector("ul")).toBeNull();
  });

  it("shows the no-data state for all-zero buckets", () => {
    const { getByText } = render(
      <StackedTimeline unit="run" ariaLabel="status" buckets={[bucket(0, { success: 0 })]} />,
    );
    expect(getByText(/no data/i)).toBeTruthy();
  });
});
