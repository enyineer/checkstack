import { describe, expect, it } from "bun:test";
import {
  brandColorStyle,
  brandHexFromHsl,
  brandHslFromHex,
} from "./brandColorStyle";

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

describe("brand colour as hex (UX critic M8)", () => {
  it("stores a picked hex as the schema's integer HSL triple", () => {
    expect(brandHslFromHex({ hex: "#24409e" })).toBe("226 63% 38%");
    expect(brandHslFromHex({ hex: "24409E" })).toBe("226 63% 38%");
  });

  it("waits for a full hex", () => {
    expect(brandHslFromHex({ hex: "#2440" })).toBeUndefined();
    expect(brandHslFromHex({ hex: "" })).toBeUndefined();
  });

  it("shows a stored triple as hex, and nothing for unset or junk", () => {
    expect(brandHexFromHsl({ hsl: "226 63% 38%" })).toMatch(/^#[0-9a-f]{6}$/);
    expect(brandHexFromHsl({ hsl: "" })).toBe("");
    expect(brandHexFromHsl({ hsl: "nope" })).toBe("");
  });

  it("round-trips through the schema format", () => {
    const hsl = brandHslFromHex({ hex: brandHexFromHsl({ hsl: "226 63% 38%" }) });
    expect(hsl).toBe("226 63% 38%");
  });
});
