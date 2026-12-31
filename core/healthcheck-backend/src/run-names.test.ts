import { describe, expect, it } from "bun:test";
import { withConfigurationNames } from "./run-names";

describe("withConfigurationNames", () => {
  // Regression (final UX critique H2): the Runs list showed raw check ids.
  it("names each run's check, and leaves a deleted check unnamed", () => {
    const runs = withConfigurationNames({
      runs: [
        { id: "r1", configurationId: "c1" },
        { id: "r2", configurationId: "gone" },
      ],
      names: new Map([["c1", "Checkout API"]]),
    });
    expect(runs).toEqual([
      { id: "r1", configurationId: "c1", configurationName: "Checkout API" },
      { id: "r2", configurationId: "gone" },
    ]);
  });
});
