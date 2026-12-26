import { describe, expect, it } from "bun:test";
import { contrastRatio, hslTripleToHex } from "@checkstack/ui";
import {
  brandColorStyle,
  brandHexFromHsl,
  brandHslFromHex,
} from "./brandColorStyle";

describe("brandColorStyle", () => {
  it("maps the brand color to the link and focus-ring tokens", () => {
    expect(brandColorStyle({ brandColorHsl: "226 63% 38%", theme: "light" })).toEqual({
      "--link": "226 63% 38%",
      "--ring": "226 63% 38%",
    });
  });

  it("keeps links readable on light and dark whatever color the owner picked", () => {
    const grounds = { light: ["#F3F3EF", "#FCFCFA"], dark: ["#121416", "#1A1D20"] };
    for (const brandColorHsl of ["50 100% 50%", "226 63% 38%", "0 0% 0%", "0 0% 100%", "140 90% 45%"]) {
      for (const theme of ["light", "dark"] as const) {
        const link = brandColorStyle({ brandColorHsl, theme })["--link"] ?? "";
        const fg = hslTripleToHex({ triple: link });
        for (const bg of grounds[theme]) {
          expect(contrastRatio({ fg, bg })).toBeGreaterThanOrEqual(4.5);
        }
        // Still the brand's hue.
        expect(link.split(" ")[0]).toBe(brandColorHsl.split(" ")[0]);
      }
    }
  });

  it("never overrides --primary (ink) or any status token", () => {
    const keys = Object.keys(
      brandColorStyle({ brandColorHsl: "262 83% 58%", theme: "light" }),
    );
    expect(keys).not.toContain("--primary");
    expect(keys.some((key) => key.startsWith("--status"))).toBe(false);
  });

  it("sets nothing without a brand color", () => {
    expect(brandColorStyle({ theme: "light" })).toEqual({});
    expect(brandColorStyle({ brandColorHsl: "", theme: "dark" })).toEqual({});
  });
});

describe("brand color as hex (UX critic M8)", () => {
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
