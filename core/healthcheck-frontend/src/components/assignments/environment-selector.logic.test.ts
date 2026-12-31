import { describe, it, expect } from "bun:test";
import {
  describeEnvironmentSelection,
  modeFromEnvironmentIds,
} from "./environment-selector.logic";

describe("modeFromEnvironmentIds", () => {
  it("null => all", () => {
    expect(modeFromEnvironmentIds(null)).toBe("all");
  });
  it("undefined => all", () => {
    expect(modeFromEnvironmentIds(undefined)).toBe("all");
  });
  it("[] => none", () => {
    expect(modeFromEnvironmentIds([])).toBe("none");
  });
  it("non-empty => specific", () => {
    expect(modeFromEnvironmentIds(["prod"])).toBe("specific");
  });
});

describe("describeEnvironmentSelection", () => {
  const environments = [
    { id: "prod", name: "Production", systemIds: ["s1"] },
    { id: "staging", name: "Staging", systemIds: ["s1", "s2"] },
  ];
  const describeFor = (environmentIds: string[] | null, systemId = "s1") =>
    describeEnvironmentSelection({ environmentIds, systemId, environments });

  it("describes each mode", () => {
    expect(describeFor(null)).toBe("All (2)");
    expect(describeFor(null, "s3")).toBe("No environments");
    expect(describeFor([])).toBe("None");
    expect(describeFor(["prod", "staging"], "s2")).toBe("Production, Staging");
  });

  it("says when the check does not run on the system", () => {
    expect(describeFor(["prod"], "s2")).toBe("Does not run: the system is not in Production");
  });

  it("claims nothing about an environment it does not know", () => {
    expect(describeFor(["gone"])).toBe("Unknown environment");
  });
});
