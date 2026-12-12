import { describe, expect, it } from "bun:test";
import { parseFieldPath } from "./fieldPath.logic";

describe("parseFieldPath", () => {
  it("humanizes a collector field path", () => {
    expect(
      parseFieldPath("collectors.healthcheck-http.request.responseTimeMs"),
    ).toEqual({
      label: "Response time",
      source: "HTTP · Request",
      strategy: "healthcheck-http",
    });
  });

  it("returns unknown shapes unchanged", () => {
    expect(parseFieldPath("custom.value")).toEqual({
      label: "custom.value",
      source: "",
      strategy: "",
    });
  });
});
