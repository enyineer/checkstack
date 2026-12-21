import { describe, expect, it } from "bun:test";
import { nextRevealStep } from "./runReveal.logic";

const DAY = 24 * 60 * 60 * 1000;

describe("nextRevealStep", () => {
  it("widens the range when the run is older than it", () => {
    const step = nextRevealStep({
      targetTime: 1000 * DAY,
      rangeStart: 2000 * DAY,
      page: 1,
      totalPages: 3,
      pageTimes: [3000 * DAY, 2900 * DAY],
      state: undefined,
    });
    expect(step.kind).toBe("widen");
    if (step.kind === "widen") expect(step.startDate.getTime()).toBe(999 * DAY);
  });

  it("jumps toward an older page by halving the pages", () => {
    const step = nextRevealStep({
      targetTime: 10,
      rangeStart: 0,
      page: 1,
      totalPages: 9,
      pageTimes: [900, 800],
      state: undefined,
    });
    expect(step).toEqual({ kind: "goto", page: 5, state: { low: 2, high: 9 } });
  });

  it("jumps back toward a newer page", () => {
    const step = nextRevealStep({
      targetTime: 850,
      rangeStart: 0,
      page: 5,
      totalPages: 9,
      pageTimes: [500, 400],
      state: { low: 2, high: 9 },
    });
    expect(step).toEqual({ kind: "goto", page: 3, state: { low: 2, high: 4 } });
  });

  it("stops when the run is inside the page's span but absent", () => {
    expect(
      nextRevealStep({
        targetTime: 450,
        rangeStart: 0,
        page: 5,
        totalPages: 9,
        pageTimes: [500, 400],
        state: undefined,
      }),
    ).toEqual({ kind: "stop" });
  });

  it("stops when no pages are left", () => {
    expect(
      nextRevealStep({
        targetTime: 1,
        rangeStart: 0,
        page: 3,
        totalPages: 3,
        pageTimes: [500, 400],
        state: { low: 3, high: 3 },
      }),
    ).toEqual({ kind: "stop" });
  });
});
