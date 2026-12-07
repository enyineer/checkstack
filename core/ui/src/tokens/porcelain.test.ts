import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  extractGeneratedRegion,
  porcelainCssVariables,
  renderPorcelainCss,
} from "./porcelain";
import { hexToHslTriple, hexToRgb, hslTripleToHex } from "./color";

const themesCss = fs.readFileSync(
  path.join(import.meta.dir, "..", "themes.css"),
  "utf8",
);

describe("porcelain tokens -> themes.css", () => {
  it("the checked-in generated block matches porcelain.ts", () => {
    // Fails when someone edits porcelain.ts without regenerating, or edits
    // the generated block by hand. Fix: `bun run --filter '@checkstack/ui' generate:tokens`.
    expect(extractGeneratedRegion({ css: themesCss })).toBe(
      renderPorcelainCss(),
    );
  });

  it("applies globally: no data-ui scope, light on :root, dark on .dark", () => {
    expect(themesCss).not.toContain("data-ui");
    const region = renderPorcelainCss();
    expect(region).toContain(":root {");
    expect(region).toContain(".dark {");
  });

  it("drops the aurora layer entirely", () => {
    expect(themesCss).not.toMatch(/aurora/i);
    expect(themesCss).not.toContain("ambient-grid");
    expect(themesCss).not.toContain("pulse-glow");
  });

  it("keeps every legacy token name alive and re-pointed", () => {
    const names = new Set(
      porcelainCssVariables({ theme: "light" }).map((e) => e.name),
    );
    for (const legacy of [
      "background",
      "foreground",
      "card",
      "popover",
      "primary",
      "primary-foreground",
      "secondary",
      "muted",
      "muted-foreground",
      "accent",
      "ring",
      "border",
      "input",
      "destructive",
      "success",
      "warning",
      "info",
      "surface",
      "surface-2",
      "surface-inset",
      "status-ok",
      "status-warn",
      "status-down",
      "status-unknown",
      "status-info",
      "grid-line",
      "chart-1",
      "chart-5",
    ]) {
      expect(names.has(legacy)).toBe(true);
    }
  });

  it("maps --primary to ink and --ring to cobalt link (not violet)", () => {
    for (const theme of ["light", "dark"] as const) {
      const vars = new Map(
        porcelainCssVariables({ theme }).map((e) => [e.name, e.value]),
      );
      expect(vars.get("primary")).toEqual(vars.get("ink"));
      expect(vars.get("ring")).toEqual(vars.get("link"));
      expect(vars.get("accent")).toEqual(vars.get("inset"));
      expect(vars.get("info")).toEqual(vars.get("muted-ink"));
    }
  });

  it("is the same set of names in light and dark", () => {
    const light = porcelainCssVariables({ theme: "light" }).map((e) => e.name);
    const dark = porcelainCssVariables({ theme: "dark" }).map((e) => e.name);
    expect(dark).toEqual(light);
    expect(new Set(light).size).toBe(light.length);
  });

  it("has no violet anywhere in the palette", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const entry of porcelainCssVariables({ theme })) {
        if (entry.value.kind !== "color") continue;
        const [hue, sat] = hexToHslTriple({ hex: entry.value.hex })
          .split(" ")
          .map((part) => Number.parseFloat(part));
        const isViolet = hue >= 255 && hue <= 320 && sat > 20;
        expect(isViolet).toBe(false);
      }
    }
  });
});

describe("hex <-> HSL triple", () => {
  it("round-trips within one 8-bit step", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const entry of porcelainCssVariables({ theme })) {
        if (entry.value.kind !== "color") continue;
        const back = hexToRgb({
          hex: hslTripleToHex({
            triple: hexToHslTriple({ hex: entry.value.hex }),
          }),
        });
        const src = hexToRgb({ hex: entry.value.hex });
        expect(Math.abs(back.r - src.r)).toBeLessThanOrEqual(1);
        expect(Math.abs(back.g - src.g)).toBeLessThanOrEqual(1);
        expect(Math.abs(back.b - src.b)).toBeLessThanOrEqual(1);
      }
    }
  });
});
