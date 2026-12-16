import { describe, expect, test } from "bun:test";
import {
  endAtForDuration,
  moveWindowStart,
  windowDurationMs,
} from "./maintenanceEditor.logic";

const START = new Date("2026-01-01T10:00:00Z");
const END = new Date("2026-01-01T12:00:00Z");
const TWO_HOURS = 2 * 60 * 60 * 1000;

describe("windowDurationMs", () => {
  test("is the span between start and end", () => {
    expect(windowDurationMs({ startAt: START, endAt: END })).toBe(TWO_HOURS);
  });

  test("is undefined for a missing date or an end before the start", () => {
    expect(windowDurationMs({ startAt: undefined, endAt: END })).toBeUndefined();
    expect(windowDurationMs({ startAt: END, endAt: START })).toBeUndefined();
  });
});

describe("endAtForDuration", () => {
  test("adds the duration to the start", () => {
    expect(endAtForDuration({ startAt: START, durationMs: TWO_HOURS })).toEqual(END);
  });

  test("is undefined without a start or a positive duration", () => {
    expect(endAtForDuration({ startAt: undefined, durationMs: TWO_HOURS })).toBeUndefined();
    expect(endAtForDuration({ startAt: START, durationMs: 0 })).toBeUndefined();
    expect(endAtForDuration({ startAt: START, durationMs: undefined })).toBeUndefined();
  });
});

describe("moveWindowStart", () => {
  test("keeps the window length when the start moves", () => {
    const nextStart = new Date("2026-01-02T08:00:00Z");
    expect(moveWindowStart({ startAt: START, endAt: END, nextStart })).toEqual({
      startAt: nextStart,
      endAt: new Date("2026-01-02T10:00:00Z"),
    });
  });

  test("leaves the end alone when the window had no valid length", () => {
    const nextStart = new Date("2026-01-02T08:00:00Z");
    expect(moveWindowStart({ startAt: END, endAt: START, nextStart })).toEqual({
      startAt: nextStart,
      endAt: START,
    });
  });
});
