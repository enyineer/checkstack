import { describe, expect, test } from "bun:test";
import { formatRelativeTime } from "./relativeTime";

const now = new Date("2026-03-10T12:00:00Z");
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = (offset: number) => new Date(now.getTime() + offset);

describe("formatRelativeTime", () => {
  test.each([
    [0, "just now", "just now"],
    [-8 * SECOND, "just now", "just now"],
    [-59 * SECOND, "just now", "just now"],
    [-61 * SECOND, "1 min ago", "1 minute ago"],
    [-5 * MINUTE - 40 * SECOND, "5 min ago", "5 minutes ago"],
    [-59.9 * MINUTE, "59 min ago", "59 minutes ago"],
    [-3 * HOUR, "3 h ago", "3 hours ago"],
    [-23.9 * HOUR, "23 h ago", "23 hours ago"],
    [-DAY, "1 day ago", "1 day ago"],
    [-2.5 * DAY, "2 days ago", "2 days ago"],
    [-45 * DAY, "1 month ago", "1 month ago"],
    [-362 * DAY, "11 months ago", "11 months ago"],
    [-800 * DAY, "2 years ago", "2 years ago"],
  ])("%d ms from now", (offset, short, long) => {
    expect(formatRelativeTime(at(offset), { now })).toBe(short);
    expect(formatRelativeTime(at(offset), { now, style: "long" })).toBe(long);
  });

  test.each([
    [3 * SECOND, "just now", "just now"],
    [30 * SECOND, "in under 1 min", "in under a minute"],
    [4 * MINUTE + 59 * SECOND, "in 5 min", "in 5 minutes"],
    [59.8 * MINUTE, "in 1 h", "in 1 hour"],
    [3 * DAY, "in 3 days", "in 3 days"],
  ])("%d ms ahead", (offset, short, long) => {
    expect(formatRelativeTime(at(offset), { now })).toBe(short);
    expect(formatRelativeTime(at(offset), { now, style: "long" })).toBe(long);
  });

  test("never counts seconds, so no page has to tick each second", () => {
    for (let second = 0; second < 3 * 3600; second += 7) {
      expect(formatRelativeTime(at(-second * SECOND), { now })).not.toMatch(/\d+ ?s\b/);
    }
  });

  test("reads strings and epochs, and is empty for absent or invalid input", () => {
    expect(formatRelativeTime(at(-HOUR).toISOString(), { now })).toBe("1 h ago");
    expect(formatRelativeTime(at(-HOUR).getTime(), { now })).toBe("1 h ago");
    expect(formatRelativeTime(null)).toBe("");
    expect(formatRelativeTime(undefined)).toBe("");
    expect(formatRelativeTime("not a date")).toBe("");
  });
});
