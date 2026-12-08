import { describe, expect, it } from "bun:test";
import {
  accessKindForUserType,
  isExternallyAccessible,
} from "./apiDocsStatus.logic";

describe("accessKindForUserType", () => {
  it("maps externally accessible user types to up", () => {
    expect(accessKindForUserType("public")).toBe("up");
    expect(accessKindForUserType("authenticated")).toBe("up");
  });

  it("maps internal-only user types to degraded", () => {
    expect(accessKindForUserType("user")).toBe("degraded");
    expect(accessKindForUserType("service")).toBe("degraded");
  });

  it("maps unknown or missing user types to nodata", () => {
    expect(accessKindForUserType(undefined)).toBe("nodata");
    expect(accessKindForUserType("")).toBe("nodata");
    expect(accessKindForUserType("something-else")).toBe("nodata");
  });
});

describe("isExternallyAccessible", () => {
  it("is true only for public and authenticated", () => {
    expect(isExternallyAccessible("public")).toBe(true);
    expect(isExternallyAccessible("authenticated")).toBe(true);
  });

  it("is false for internal-only and unknown types", () => {
    expect(isExternallyAccessible("user")).toBe(false);
    expect(isExternallyAccessible("service")).toBe(false);
    expect(isExternallyAccessible(undefined)).toBe(false);
    expect(isExternallyAccessible("nope")).toBe(false);
  });
});
