import { describe, expect, it } from "bun:test";
import { readUrlState, writeUrlState } from "./url-state";

describe("url state", () => {
  it("reads a valid range + refresh + viewPanel", () => {
    expect(
      readUrlState({
        params: new URLSearchParams("from=now-1h&to=now&refresh=30&viewPanel=p1"),
      }),
    ).toEqual({
      timeRange: { from: "now-1h", to: "now" },
      refreshSeconds: 30,
      viewPanel: "p1",
    });
  });

  it("ignores invalid values", () => {
    expect(
      readUrlState({ params: new URLSearchParams("from=yesterday&to=now&refresh=-5") }),
    ).toEqual({});
  });

  it("writes and clears values, keeping unrelated params", () => {
    const next = writeUrlState({
      params: new URLSearchParams("tab=x&refresh=30&viewPanel=p1"),
      state: {
        timeRange: { from: "now-7d", to: "now" },
        refreshSeconds: 0,
        viewPanel: undefined,
      },
    });
    expect(next.toString()).toBe("tab=x&refresh=0&from=now-7d&to=now");
    // Off stays off, instead of falling back to the dashboard's default.
    expect(readUrlState({ params: next }).refreshSeconds).toBe(0);
  });
});
