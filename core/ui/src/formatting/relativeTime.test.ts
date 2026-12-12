import { describe, expect, test } from "bun:test";

import { formatCompactAgo, formatRelativeTime } from "./relativeTime";

describe("formatRelativeTime", () => {
  test("formats a past time with an 'ago' suffix", () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const result = formatRelativeTime(fiveMinutesAgo);
    expect(result).toContain("minutes");
    expect(result).toContain("ago");
  });

  test("formats a future time with an 'in' prefix", () => {
    const inTwoHours = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const result = formatRelativeTime(inTwoHours);
    expect(result).toContain("in");
    expect(result).toContain("hour");
  });

  test("accepts an ISO string", () => {
    const iso = new Date(Date.now() - 60 * 1000).toISOString();
    expect(formatRelativeTime(iso)).toContain("ago");
  });

  test("accepts a numeric epoch (ms)", () => {
    const ms = Date.now() - 60 * 1000;
    expect(formatRelativeTime(ms)).toContain("ago");
  });

  test("returns empty string for absent input", () => {
    expect(formatRelativeTime(null)).toBe("");
    expect(formatRelativeTime(undefined)).toBe("");
  });

  test("returns empty string for invalid input", () => {
    expect(formatRelativeTime("not-a-date")).toBe("");
  });
});

describe("formatCompactAgo", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  const ago = (ms: number) => formatCompactAgo({ from: new Date(now.getTime() - ms), now });

  test("buckets seconds, minutes, hours and days", () => {
    expect(ago(2_000)).toBe("just now");
    expect(ago(8_000)).toBe("8s ago");
    expect(ago(3 * 60_000)).toBe("3m ago");
    expect(ago(2 * 3_600_000)).toBe("2h ago");
    expect(ago(4 * 86_400_000)).toBe("4d ago");
  });

  test("clamps a future timestamp to just now", () => {
    expect(formatCompactAgo({ from: new Date(now.getTime() + 5000), now })).toBe("just now");
  });
});
