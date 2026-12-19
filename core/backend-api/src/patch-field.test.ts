import { describe, it, expect } from "bun:test";
import { resolvePatchField } from "./patch-field";

describe("resolvePatchField", () => {
  it("leaves an omitted field unchanged (undefined)", () => {
    expect(resolvePatchField({ value: undefined, cleared: null })).toBeUndefined();
  });

  it("maps null to the cleared value instead of dropping it", () => {
    expect(resolvePatchField({ value: null, cleared: null })).toBeNull();
    expect(resolvePatchField({ value: null, cleared: {} })).toEqual({});
  });

  it("passes a real value (including empty string and zero) through", () => {
    expect(resolvePatchField({ value: "x", cleared: null })).toBe("x");
    expect(resolvePatchField({ value: "", cleared: null })).toBe("");
    expect(resolvePatchField({ value: 0, cleared: null })).toBe(0);
  });
});
