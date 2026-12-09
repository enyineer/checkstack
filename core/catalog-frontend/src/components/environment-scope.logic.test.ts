import { describe, expect, it } from "bun:test";
import {
  environmentPickerLabel,
  organizationDefaultEnvironmentId,
} from "./environment-scope.logic";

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

describe("organizationDefaultEnvironmentId", () => {
  it("returns the environment flagged as the organization default", () => {
    expect(
      organizationDefaultEnvironmentId({
        environments: [
          { id: "e1", isDefault: false },
          { id: "e2", isDefault: true },
        ],
      }),
    ).toBe("e2");
  });

  it("is undefined when no environment is the default", () => {
    expect(
      organizationDefaultEnvironmentId({
        environments: [{ id: "e1" }, { id: "e2", isDefault: false }],
      }),
    ).toBeUndefined();
    expect(
      organizationDefaultEnvironmentId({ environments: [] }),
    ).toBeUndefined();
  });
});
