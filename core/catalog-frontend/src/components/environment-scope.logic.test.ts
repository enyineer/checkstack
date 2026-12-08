import { describe, expect, it } from "bun:test";
import { environmentPickerLabel } from "./environment-scope.logic";

const environments = [
  { id: "e1", name: "Production" },
  { id: "e2", name: "Staging" },
];

describe("environmentPickerLabel", () => {
  it("names the selected environment", () => {
    expect(environmentPickerLabel({ environments, environmentId: "e2" })).toBe(
      "Staging",
    );
  });

  it("says all environments when none is selected", () => {
    expect(
      environmentPickerLabel({ environments, environmentId: undefined }),
    ).toBe("All environments");
  });

  it("flags an id that is not in the list", () => {
    expect(
      environmentPickerLabel({ environments, environmentId: "gone" }),
    ).toBe("Unknown environment");
  });
});
