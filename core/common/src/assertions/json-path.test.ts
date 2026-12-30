import { describe, expect, it } from "bun:test";
import { extractJsonPathValue, queryJsonPath } from "./json-path";

describe("a document that is a single value", () => {
  it.each([false, 0, "", null, true, 7, "text"])("answers $ with %p itself", (json) => {
    expect(extractJsonPathValue({ path: "$", json })).toBe(json);
    expect(queryJsonPath({ path: "$", json })).toEqual([{ path: "$", value: json }]);
  });

  it.each([false, 0, null, "text"])("finds nothing deeper in %p", (json) => {
    expect(extractJsonPathValue({ path: "$.length", json })).toBeUndefined();
    expect(extractJsonPathValue({ path: "$..*", json })).toEqual([]);
    expect(queryJsonPath({ path: "$.length", json })).toEqual([]);
  });

  it("still refuses a blocked expression", () => {
    expect(() => queryJsonPath({ path: "$[?(@.a)]", json: { a: [1] } })).toThrow();
  });
});
