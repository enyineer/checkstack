import { describe, expect, it } from "bun:test";
import { brandColorStyle } from "./brandColorStyle";

describe("brandColorStyle", () => {
  it("maps the brand colour to the link and focus-ring tokens", () => {
    expect(brandColorStyle({ brandColorHsl: "262 83% 58%" })).toEqual({
      "--link": "262 83% 58%",
      "--ring": "262 83% 58%",
    });
  });

  it("never overrides --primary (ink) or any status token", () => {
    const keys = Object.keys(brandColorStyle({ brandColorHsl: "262 83% 58%" }));
    expect(keys).not.toContain("--primary");
    expect(keys.some((key) => key.startsWith("--status"))).toBe(false);
  });

  it("sets nothing without a brand colour", () => {
    expect(brandColorStyle({})).toEqual({});
    expect(brandColorStyle({ brandColorHsl: "" })).toEqual({});
  });
});
