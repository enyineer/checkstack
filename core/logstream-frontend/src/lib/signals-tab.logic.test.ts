import { describe, expect, it } from "bun:test";
import { readExploreQueryParams } from "@checkstack/dashboards-common";
import {
  applySignalsFiltersPatch,
  emptySignalsFilters,
  type SignalsFiltersPatch,
} from "@checkstack/telemetry-common";
import type { LogPattern } from "@checkstack/logstream-common";
import {
  logsOpenAsQueryHref,
  toLogSearchInput,
  toSeverityBands,
  toStreamScope,
  topPatternRows,
  linkedSystemRows,
  linkedTraceWindow,
  logsTabCount,
  pickSampleTraceLine,
} from "./signals-tab.logic";

function filtersOf(patch: SignalsFiltersPatch) {
  return applySignalsFiltersPatch({ filters: emptySignalsFilters(), patch });
}

describe("toStreamScope", () => {
  it("omits empty selections (= every readable stream)", () => {
    expect(toStreamScope({ filters: filtersOf({}) })).toEqual({});
  });
  it("passes streams and systems through", () => {
    expect(
      toStreamScope({ filters: filtersOf({ stream: ["s"], system: ["y"] }) }),
    ).toEqual({ streamIds: ["s"], systemIds: ["y"] });
  });
});

describe("toSeverityBands", () => {
  it("keeps known bands in canonical order and drops unknown levels", () => {
    expect(toSeverityBands({ levels: ["fatal", "bogus", "warn"] })).toEqual([
      "warn",
      "fatal",
    ]);
  });
});

describe("toLogSearchInput", () => {
  it("maps every filter onto the search input", () => {
    const input = toLogSearchInput({
      filters: filtersOf({
        q: "timeout",
        level: ["error"],
        pattern: "p1",
        trace: "t1",
      }),
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-01T01:00:00.000Z",
      limit: 100,
    });
    expect(input).toEqual({
      from: new Date("2026-01-01T00:00:00.000Z"),
      to: new Date("2026-01-01T01:00:00.000Z"),
      limit: 100,
      text: "timeout",
      severityBands: ["error"],
      patternId: "p1",
      traceId: "t1",
    });
  });
});

describe("topPatternRows", () => {
  it("returns the top patterns with their share", () => {
    const patterns = [
      { id: "a", totalCount: 30 },
      { id: "b", totalCount: 10 },
      { id: "c", totalCount: 5 },
    ] as LogPattern[];
    const rows = topPatternRows({ patterns, limit: 2 });
    expect(rows.map((row) => [row.pattern.id, row.share])).toEqual([
      ["a", 0.75],
      ["b", 0.25],
    ]);
  });
});

describe("logsOpenAsQueryHref", () => {
  it("is only offered for exactly one covered stream", () => {
    const filters = filtersOf({});
    expect(logsOpenAsQueryHref({ filters, coveredStreamIds: [] })).toBe(
      undefined,
    );
    expect(
      logsOpenAsQueryHref({ filters, coveredStreamIds: ["a", "b"] }),
    ).toBeUndefined();
  });

  it("seeds a logstream.logs query bound to the single system filter", () => {
    const href = logsOpenAsQueryHref({
      filters: filtersOf({ q: "boom", level: ["error"], system: ["sys"] }),
      coveredStreamIds: ["s1"],
    });
    expect(href).toBeDefined();
    const seed = readExploreQueryParams({
      params: new URLSearchParams(href?.split("?")[1]),
    });
    expect(seed).toEqual({
      dataSourceId: "logstream.logs",
      systemId: "sys",
      query: {
        streamId: "s1",
        mode: "events",
        text: "boom",
        severityBands: ["error"],
        limit: 100,
      },
    });
  });
});

describe("logsTabCount", () => {
  it("counts readable streams and those with problems", () => {
    expect(logsTabCount({ summaries: [{ last24hErrorCount: 3 }, { last24hErrorCount: 0 }, { last24hErrorCount: 1 }] })).toEqual(
      { total: 3, problems: 2 },
    );
  });

  it("is zero without streams", () => {
    expect(logsTabCount({ summaries: [] })).toEqual({ total: 0, problems: 0 });
  });
});

describe("pickSampleTraceLine", () => {
  const at = (iso: string) => new Date(iso);
  it("picks the newest traced line of the pattern", () => {
    expect(
      pickSampleTraceLine({
        patternId: "p1",
        events: [
          { patternId: "p1", traceId: "old", ts: at("2026-01-01T10:00:00Z") },
          { patternId: "p1", traceId: "new", ts: at("2026-01-01T11:00:00Z") },
          { patternId: "p2", traceId: "other", ts: at("2026-01-01T12:00:00Z") },
          { patternId: "p1", traceId: null, ts: at("2026-01-01T13:00:00Z") },
        ],
      }),
    ).toEqual({ traceId: "new", ts: at("2026-01-01T11:00:00Z") });
  });

  it("returns undefined when no line of the pattern has a trace", () => {
    expect(
      pickSampleTraceLine({
        patternId: "p1",
        events: [{ patternId: "p1", traceId: null, ts: at("2026-01-01T10:00:00Z") }],
      }),
    ).toBeUndefined();
  });
});

describe("linkedTraceWindow", () => {
  it("pads the sample line symmetrically", () => {
    const ts = new Date("2026-01-01T10:00:00Z");
    const window = linkedTraceWindow({ ts });
    expect(ts.getTime() - window.from.getTime()).toBe(5 * 60 * 1000);
    expect(window.to.getTime() - ts.getTime()).toBe(5 * 60 * 1000);
  });
});

describe("linkedSystemRows", () => {
  it("names known systems, keeps the id for unknown ones and caps the list", () => {
    expect(
      linkedSystemRows({
        systemIds: ["a", "b", "c"],
        systems: [{ id: "a", name: "Checkout" }],
        limit: 2,
      }),
    ).toEqual([
      { id: "a", name: "Checkout" },
      { id: "b", name: "b" },
    ]);
  });

  it("falls back to ids while the system list has not loaded", () => {
    expect(
      linkedSystemRows({ systemIds: ["a"], systems: undefined, limit: 5 }),
    ).toEqual([{ id: "a", name: "a" }]);
  });
});
