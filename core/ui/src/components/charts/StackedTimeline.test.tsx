import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { StackedTimeline, formatBucketSpan } from "./StackedTimeline";

const HOUR = 3_600_000;
const start = new Date(2026, 5, 15, 10, 0).getTime();

describe("formatBucketSpan", () => {
  it("shows a time span within one day", () => {
    expect(formatBucketSpan({ start, end: start + HOUR })).toBe(
      "Jun 15, 10:00 – 11:00",
    );
  });

  it("includes both dates when a short bucket crosses midnight", () => {
    const late = new Date(2026, 5, 15, 23, 30).getTime();
    expect(formatBucketSpan({ start: late, end: late + HOUR })).toBe(
      "Jun 15, 23:30 – Jun 16, 00:30",
    );
  });

  it("shows dates only for day-long buckets", () => {
    const day = new Date(2026, 5, 15).getTime();
    expect(formatBucketSpan({ start: day, end: day + 24 * HOUR })).toBe("Jun 15");
    expect(formatBucketSpan({ start: day, end: day + 48 * HOUR })).toBe(
      "Jun 15 – Jun 16",
    );
  });
});

describe("StackedTimeline legend", () => {
  const bucket = (i: number, counts: Record<string, number>) => ({
    start: start + i * HOUR,
    end: start + (i + 1) * HOUR,
    counts,
  });

  it("lists only the layers present, when there is more than one", () => {
    const { container } = render(
      <StackedTimeline
        ariaLabel="status"
        buckets={[bucket(0, { ok: 5, down: 1 }), bucket(1, { ok: 6 })]}
      />,
    );
    const items = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["Healthy", "Unhealthy"]);
  });

  it("omits the legend for a single layer or when disabled", () => {
    const single = render(
      <StackedTimeline ariaLabel="status" buckets={[bucket(0, { ok: 5 })]} />,
    );
    expect(single.container.querySelector("ul")).toBeNull();
    const off = render(
      <StackedTimeline
        ariaLabel="status"
        showLegend={false}
        buckets={[bucket(0, { ok: 5, down: 1 })]}
      />,
    );
    expect(off.container.querySelector("ul")).toBeNull();
  });

  it("shows the no-data state for all-zero buckets", () => {
    const { getByText } = render(
      <StackedTimeline ariaLabel="status" buckets={[bucket(0, { ok: 0 })]} />,
    );
    expect(getByText(/no data/i)).toBeTruthy();
  });
});
