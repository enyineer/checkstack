import { describe, expect, it } from "bun:test";
import {
  applySignalsFiltersPatch,
  buildSignalsHref,
  emptySignalsFilters,
  isEmptySignalsFilters,
  MAX_SIGNALS_FILTER_VALUES,
  readSignalsFilters,
  resolveSignalsTab,
  writeSignalsFilters,
} from "./signals-explorer";

describe("readSignalsFilters", () => {
  it("reads repeated and single params, dropping blanks and duplicates", () => {
    const params = new URLSearchParams(
      "system=a&system=b&system=a&stream=&level=error&q=%20timeout%20&trace=t1&unknown=x",
    );
    expect(readSignalsFilters({ params })).toEqual({
      system: ["a", "b"],
      stream: [],
      level: ["error"],
      q: "timeout",
      trace: "t1",
    });
  });

  it("caps multi-value lists", () => {
    const params = new URLSearchParams();
    for (let i = 0; i < MAX_SIGNALS_FILTER_VALUES + 10; i++) {
      params.append("stream", `s${i}`);
    }
    expect(readSignalsFilters({ params }).stream).toHaveLength(
      MAX_SIGNALS_FILTER_VALUES,
    );
  });
});

describe("writeSignalsFilters", () => {
  it("round-trips and keeps non-filter params (global scope)", () => {
    const filters = applySignalsFiltersPatch({
      filters: emptySignalsFilters(),
      patch: { system: ["a"], q: "boom", service: "api" },
    });
    const written = writeSignalsFilters({
      params: new URLSearchParams("env=prod&from=now-1h&q=old&level=warn"),
      filters,
    });
    expect(written.get("env")).toBe("prod");
    expect(written.get("from")).toBe("now-1h");
    expect(written.getAll("level")).toEqual([]);
    expect(readSignalsFilters({ params: written })).toEqual(filters);
  });
});

describe("applySignalsFiltersPatch", () => {
  it("clears keys patched with undefined, blank or []", () => {
    const start = applySignalsFiltersPatch({
      filters: emptySignalsFilters(),
      patch: { q: "x", level: ["error"], trace: "t" },
    });
    const next = applySignalsFiltersPatch({
      filters: start,
      patch: { q: undefined, level: [], trace: "  " },
    });
    expect(isEmptySignalsFilters({ filters: next })).toBe(true);
    // the input is not mutated
    expect(start.q).toBe("x");
  });
});

describe("buildSignalsHref", () => {
  it("builds a kind path with encoded filters", () => {
    expect(
      buildSignalsHref({
        kind: "logs",
        filters: { trace: "abc", system: ["s1"] },
      }),
    ).toBe("/signals/logs?system=s1&trace=abc");
    expect(buildSignalsHref({ kind: "traces" })).toBe("/signals/traces");
  });

  it("keeps the passed scope params", () => {
    expect(
      buildSignalsHref({
        kind: "metrics",
        filters: { metric: "cpu" },
        keep: new URLSearchParams("from=now-6h&metric=old"),
      }),
    ).toBe("/signals/metrics?from=now-6h&metric=cpu");
  });

  it("rejects a kind that is not a slug", () => {
    expect(() => buildSignalsHref({ kind: "../admin" })).toThrow();
  });
});

describe("resolveSignalsTab", () => {
  const tabs = [
    { kind: "traces", order: 20 },
    { kind: "logs", order: 0 },
  ];
  it("returns the requested tab when registered", () => {
    expect(resolveSignalsTab({ tabs, requestedKind: "traces" })?.kind).toBe(
      "traces",
    );
  });
  it("falls back to the first tab by order", () => {
    expect(resolveSignalsTab({ tabs, requestedKind: "nope" })?.kind).toBe(
      "logs",
    );
    expect(resolveSignalsTab({ tabs, requestedKind: undefined })?.kind).toBe(
      "logs",
    );
  });
  it("returns undefined without tabs", () => {
    expect(
      resolveSignalsTab({ tabs: [], requestedKind: "logs" }),
    ).toBeUndefined();
  });
});
