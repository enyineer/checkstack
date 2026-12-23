import { describe, expect, it } from "bun:test";
import { formatTimeSpan, formatValue } from "./format";

describe("formatValue", () => {
  it("renders missing values as a dash", () => {
    expect(formatValue({ value: null })).toBe("–");
    expect(formatValue({ value: Number.NaN, unit: "ms" })).toBe("–");
  });

  it("formats durations across magnitudes", () => {
    expect(formatValue({ value: 0.5, unit: "ms" })).toBe("500 µs");
    expect(formatValue({ value: 0, unit: "ms" })).toBe("0 ms");
    expect(formatValue({ value: 42.123, unit: "ms" })).toBe("42.1 ms");
    expect(formatValue({ value: 1500, unit: "ms" })).toBe("1.5 s");
    expect(formatValue({ value: 90, unit: "s" })).toBe("1.5 min");
    expect(formatValue({ value: 7_200_000, unit: "ms" })).toBe("2 h");
  });

  it("formats percent, bytes and short", () => {
    expect(formatValue({ value: 99.951, unit: "percent" })).toBe("99.95%");
    expect(formatValue({ value: 50, unit: "percent" })).toBe("50%");
    expect(formatValue({ value: 1536, unit: "bytes" })).toBe("1.5 KB");
    expect(formatValue({ value: 1_250_000, unit: "short" })).toBe("1.25M");
    expect(formatValue({ value: 42, unit: "count" })).toBe("42");
    expect(formatValue({ value: 12.5, unit: "reqps" })).toBe("12.5 req/s");
  });

  it("honours explicit decimals and custom units", () => {
    expect(formatValue({ value: 3.14159, decimals: 2 })).toBe("3.14");
    expect(formatValue({ value: 3, unit: "rpm" })).toBe("3 rpm");
  });
});

describe("formatTimeSpan", () => {
  it("shows the day once for a same-day bucket", () => {
    const from = new Date(2026, 11, 5, 10, 20).getTime();
    const label = formatTimeSpan({ from, to: from + 600_000 });
    expect(label.split(" to ")).toHaveLength(2);
    expect(label.match(/5/g)?.length).toBeGreaterThanOrEqual(1);
    expect(label).toContain(",");
  });

  it("names both days when the bucket crosses midnight", () => {
    const from = new Date(2026, 11, 5, 18, 0).getTime();
    const label = formatTimeSpan({ from, to: from + 12 * 3_600_000 });
    expect(label).toMatch(/5, .* to .*6, /);
  });
});
