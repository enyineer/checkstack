import { describe, expect, it } from "bun:test";
import {
  accessKindForUserType,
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
