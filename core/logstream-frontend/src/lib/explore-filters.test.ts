import { describe, expect, it } from "bun:test";
import type { LogEvent } from "@checkstack/logstream-common";
import {
  hasActiveFilters,
  mergeOlderEvents,
  toggleBand,
  toSearchInput,
  type ExploreFilters,
} from "./explore-filters";

function event(id: string, tsMs: number): LogEvent {
  return {
    id,
    streamId: "s1",
    ts: new Date(tsMs),
    observedAt: new Date(tsMs),
    severityNumber: 9,
    severityText: null,
    band: "info",
    body: `line ${id}`,
    attributes: null,
    resource: null,
    patternId: null,
    traceId: null,
    spanId: null,
  };
}

const EMPTY_EXPLORE_FILTERS: ExploreFilters = {
  text: "",
  severityBands: [],
  patternId: null,
  traceId: "",
};

describe("toggleBand", () => {
  it("adds a band and keeps canonical order", () => {
    expect(toggleBand(["error"], "debug")).toEqual(["debug", "error"]);
    expect(toggleBand(["warn"], "fatal")).toEqual(["warn", "fatal"]);
  });

  it("removes an already-selected band", () => {
    expect(toggleBand(["warn", "error"], "warn")).toEqual(["error"]);
  });
});

describe("hasActiveFilters", () => {
  it("is false for the empty filter set", () => {
    expect(hasActiveFilters(EMPTY_EXPLORE_FILTERS)).toBe(false);
  });

  it("is true when any facet is set", () => {
    expect(hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, text: "boom" })).toBe(true);
    expect(
      hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, severityBands: ["error"] }),
    ).toBe(true);
    expect(
      hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, patternId: "p1" }),
    ).toBe(true);
    expect(
      hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, traceId: "abc123" }),
    ).toBe(true);
  });

  it("ignores whitespace-only text", () => {
    expect(hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, text: "   " })).toBe(
      false,
    );
  });

  it("ignores whitespace-only traceId", () => {
    expect(hasActiveFilters({ ...EMPTY_EXPLORE_FILTERS, traceId: "   " })).toBe(
      false,
    );
  });
});

const RANGE = {
  start: new Date("2026-01-01T00:00:00Z"),
  end: new Date("2026-01-02T00:00:00Z"),
};

describe("toSearchInput", () => {
  it("omits empty facets and trims text", () => {
    const input = toSearchInput({
      streamId: "s1",
      filters: { ...EMPTY_EXPLORE_FILTERS, text: "  oops  " },
      range: RANGE,
    });
    // Always bounded by the range of the top bar, never the whole history.
    expect(input).toEqual({
      streamId: "s1",
      text: "oops",
      from: RANGE.start,
      to: RANGE.end,
      limit: 100,
    });
    expect("severityBands" in input).toBe(false);
    expect("patternId" in input).toBe(false);
    expect("cursor" in input).toBe(false);
  });

  it("forwards set facets, cursor and limit", () => {
    const cursor = { ts: new Date("2026-01-01T12:00:00Z"), id: "42" };
    const filters: ExploreFilters = {
      text: "",
      severityBands: ["error", "fatal"],
      patternId: "pat-1",
      traceId: "  trace-42  ",
    };
    const input = toSearchInput({ streamId: "s1", filters, range: RANGE, cursor, limit: 50 });
    expect(input).toEqual({
      streamId: "s1",
      severityBands: ["error", "fatal"],
      patternId: "pat-1",
      traceId: "trace-42",
      from: RANGE.start,
      to: RANGE.end,
      cursor,
      limit: 50,
    });
    expect("text" in input).toBe(false);
  });

  it("omits a blank traceId", () => {
    const input = toSearchInput({
      streamId: "s1",
      filters: { ...EMPTY_EXPLORE_FILTERS, traceId: "   " },
      range: RANGE,
    });
    expect("traceId" in input).toBe(false);
  });
});

describe("mergeOlderEvents", () => {
  it("appends the older page after the current list", () => {
    const current = [event("3", 300), event("2", 200)];
    const incoming = [event("1", 100)];
    const merged = mergeOlderEvents({ current, incoming });
    expect(merged.map((e) => e.id)).toEqual(["3", "2", "1"]);
  });

  it("de-duplicates overlapping ids from a live refresh", () => {
    const current = [event("3", 300), event("2", 200)];
    const incoming = [event("2", 200), event("1", 100)];
    const merged = mergeOlderEvents({ current, incoming });
    expect(merged.map((e) => e.id)).toEqual(["3", "2", "1"]);
  });

  it("returns the current list unchanged when the older page is empty", () => {
    const current = [event("3", 300)];
    expect(mergeOlderEvents({ current, incoming: [] })).toEqual(current);
  });
});
