import { describe, expect, it } from "bun:test";
import { overviewPending } from "./overviewPending.logic";

const state = (overrides: Partial<Parameters<typeof overviewPending>[0]> = {}) =>
  overviewPending({
    cardIds: ["a", "b"],
    reported: new Set(["a", "b"]),
    loadingIds: new Set(),
    rendered: new Set(),
    silenceElapsed: false,
    graceElapsed: false,
    ...overrides,
  });

describe("overviewPending", () => {
  it("waits for a card that reports it is loading, until the grace ends", () => {
    expect(state()).toBe(false);
    expect(state({ loadingIds: new Set(["b"]) })).toBe(true);
    expect(state({ loadingIds: new Set(["b"]), silenceElapsed: true })).toBe(true);
    expect(state({ loadingIds: new Set(["b"]), graceElapsed: true })).toBe(false);
  });

  it("a card that never reports does not blank the page once it rendered", () => {
    const reported = new Set(["a"]);
    expect(state({ reported })).toBe(true);
    expect(state({ reported, rendered: new Set(["b"]) })).toBe(false);
    expect(state({ reported, silenceElapsed: true })).toBe(false);
  });

  it("has nothing to wait for without cards", () => {
    expect(state({ cardIds: [], reported: new Set() })).toBe(false);
  });
});
