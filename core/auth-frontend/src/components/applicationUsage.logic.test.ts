import { describe, expect, test } from "bun:test";
import { applicationDeleteFacts } from "./applicationUsage.logic";

describe("applicationDeleteFacts", () => {
  test("speaks of nothing running as it only when that is known", () => {
    expect(
      applicationDeleteFacts({ usage: { uses: [], hiddenCount: 0, complete: true } }).loses,
    ).toBe("Its secret stops working at once.");
    for (const usage of [undefined, { uses: [], hiddenCount: 0, complete: false }]) {
      expect(applicationDeleteFacts({ usage }).loses).toContain("could not find out");
    }
  });

  test("names what the reader may see and counts the rest", () => {
    const facts = applicationDeleteFacts({
      usage: {
        uses: [{ kindLabel: "Automation", name: "Open incident" }],
        hiddenCount: 2,
        complete: true,
      },
    });
    expect(facts.loses).toContain("3 things run as it");
    expect(facts.shown.map((use) => use.name)).toEqual(["Open incident"]);
    expect(facts.more).toBe("And 2 more.");
  });
});
