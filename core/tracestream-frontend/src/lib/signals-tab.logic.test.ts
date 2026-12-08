import { describe, expect, it } from "bun:test";
import { readExploreQueryParams } from "@checkstack/dashboards-common";
import type { StreamTraceSummary } from "@checkstack/tracestream-common";
import {
  applySignalsFiltersPatch,
  emptySignalsFilters,
  type SignalsFiltersPatch,
} from "@checkstack/telemetry-common";
import {
  selectedTrace,
  toTraceSearchInput,
  tracesOpenAsQueryHref,
  tracesTabCount,
} from "./signals-tab.logic";

function filtersOf(patch: SignalsFiltersPatch) {
  return applySignalsFiltersPatch({ filters: emptySignalsFilters(), patch });
}

function trace(traceId: string, streamId: string): StreamTraceSummary {
  return {
    traceId,
    streamId,
    rootServiceName: "api",
    rootSpanName: "GET /",
    startTs: new Date(0),
    durationMs: 12,
    spanCount: 3,
    errorSpanCount: 0,
    hasError: false,
    retained: true,
    lastSpanAt: new Date(0),
  };
}

describe("toTraceSearchInput", () => {
  it("maps filters and drops an invalid status", () => {
    expect(
      toTraceSearchInput({
        filters: filtersOf({ service: "api", status: "bogus", stream: ["s"] }),
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-01-01T01:00:00.000Z",
        limit: 50,
      }),
    ).toEqual({
      streamIds: ["s"],
      from: new Date("2026-01-01T00:00:00.000Z"),
      to: new Date("2026-01-01T01:00:00.000Z"),
      limit: 50,
      serviceName: "api",
    });
  });

  it("passes a valid status and trace id", () => {
    const input = toTraceSearchInput({
      filters: filtersOf({ status: "error", trace: "t1" }),
      from: "2026-01-01T00:00:00.000Z",
      to: "2026-01-01T01:00:00.000Z",
      limit: 50,
    });
    expect(input.status).toBe("error");
    expect(input.traceId).toBe("t1");
  });
});

describe("selectedTrace", () => {
  it("finds the hit for the trace filter", () => {
    const traces = [trace("a", "s1"), trace("b", "s2")];
    expect(selectedTrace({ filters: { trace: "b" }, traces })?.streamId).toBe(
      "s2",
    );
    expect(selectedTrace({ filters: {}, traces })).toBeUndefined();
    expect(selectedTrace({ filters: { trace: "z" }, traces })).toBeUndefined();
  });
});

describe("tracesOpenAsQueryHref", () => {
  it("needs exactly one covered stream", () => {
    expect(
      tracesOpenAsQueryHref({ filters: filtersOf({}), coveredStreamIds: [] }),
    ).toBeUndefined();
  });

  it("seeds an errors query for the error status", () => {
    const href = tracesOpenAsQueryHref({
      filters: filtersOf({ status: "error", service: "api" }),
      coveredStreamIds: ["s1"],
    });
    const seed = readExploreQueryParams({
      params: new URLSearchParams(href?.split("?")[1]),
    });
    expect(seed?.dataSourceId).toBe("tracestream.traces");
    expect(seed?.query).toMatchObject({
      streamId: "s1",
      mode: "errors",
      serviceName: "api",
      onlyErrors: true,
    });
  });
});

describe("tracesTabCount", () => {
  it("counts readable streams and those with problems", () => {
    expect(tracesTabCount({ summaries: [{ errorTraces24h: 0 }, { errorTraces24h: 2 }] })).toEqual(
      { total: 2, problems: 1 },
    );
  });

  it("is zero without streams", () => {
    expect(tracesTabCount({ summaries: [] })).toEqual({ total: 0, problems: 0 });
  });
});
