import { describe, expect, it } from "bun:test";
import { countLabel } from "./count-label";

describe("countLabel", () => {
  it("uses the singular form for exactly one", () => {
    expect(countLabel({ count: 1, singular: "run" })).toBe("1 run");
    expect(countLabel({ count: 1, singular: "system" })).toBe("1 system");
  });

  it("defaults the plural to the singular plus s", () => {
    expect(countLabel({ count: 0, singular: "run" })).toBe("0 runs");
    expect(countLabel({ count: 3, singular: "run" })).toBe("3 runs");
  });

  it("honours an explicit plural for irregular nouns", () => {
    expect(countLabel({ count: 1, singular: "series", plural: "series" })).toBe(
      "1 series",
    );
    expect(countLabel({ count: 2, singular: "series", plural: "series" })).toBe(
      "2 series",
    );
    expect(countLabel({ count: 2, singular: "person", plural: "people" })).toBe(
      "2 people",
    );
  });
});

describe("countLabel thousands", () => {
  it("groups thousands so large counts stay readable", () => {
    expect(countLabel({ count: 8640, singular: "run" })).toBe("8,640 runs");
  });
});
