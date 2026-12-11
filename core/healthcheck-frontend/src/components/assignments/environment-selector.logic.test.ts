import { describe, it, expect } from "bun:test";
import {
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
