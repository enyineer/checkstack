import { describe, expect, it } from "bun:test";
import { ALL_UP, fleetHealthCaption } from "./fleetHealth.logic";

/**
 * The dashboard's fleet-health headline names the problems with the Problems
 * glossary, never "issues" (Home's dashboard surfaces and the Problems pages
 * must read as one feature).
 */
describe("fleetHealthCaption", () => {
  it("names the all-clear with the status word", () => {
    expect(
      fleetHealthCaption({
        problemsCount: 0,
        counts: { error: 0, warn: 0, info: 0 },
      }),
    ).toEqual({ caption: ALL_UP, tone: "up" });
    expect(ALL_UP).toBe("All systems up");
  });

  it("captions critical problems with the Problems glossary, never 'issues'", () => {
    const critical = fleetHealthCaption({
      problemsCount: 3,
      counts: { error: 3, warn: 0, info: 0 },
    });
    expect(critical).toEqual({ caption: "Critical problems active", tone: "down" });
    expect(critical.caption).not.toMatch(/\bissues?\b/i);
  });

  it("falls back to the degraded and watch captions", () => {
    expect(
      fleetHealthCaption({
        problemsCount: 2,
        counts: { error: 0, warn: 2, info: 0 },
      }),
    ).toEqual({ caption: "Degraded performance", tone: "degraded" });
    expect(
      fleetHealthCaption({
        problemsCount: 1,
        counts: { error: 0, warn: 0, info: 1 },
      }),
    ).toEqual({ caption: "Worth a look", tone: "neutral" });
  });
});
