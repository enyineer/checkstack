import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  contrastRatio,
  hexToRgb,
  hslTripleToHex,
} from "../../tokens/color";
import {
  assignSeriesStyles,
  SERIES_DASHES,
  SERIES_TOKEN_ORDER,
  seriesStyle,
} from "./chart-palette";

/** The SHIPPED css, as the themes contrast test reads it. */
const css = readFileSync(join(import.meta.dir, "../../themes.css"), "utf8");

function readVars({ selector }: { selector: ":root" | ".dark" }) {
  const start = css.indexOf(`${selector} {`);
  const end = css.indexOf("\n  }", start);
  const vars = new Map<string, string>();
  for (const m of css.slice(start, end).matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    vars.set(m[1], m[2].replace(/\/\*.*?\*\//g, "").trim());
  }
  return vars;
}

function lab(hex: string): [number, number, number] {
  const { r, g, b } = hexToRgb({ hex });
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const X = t((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const Y = t(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const Z = t((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}

function deltaE(a: string, b: string): number {
  const x = lab(a);
  const y = lab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

describe("seriesStyle", () => {
  it("uses ten distinct token slots before repeating", () => {
    const slots = Array.from({ length: 10 }, (_, i) => seriesStyle({ index: i }).slot);
    expect(new Set(slots).size).toBe(10);
    expect(new Set(slots)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  });

  it("starts solid and varies the dash pattern once the hues repeat", () => {
    expect(seriesStyle({ index: 0 }).dash).toBeUndefined();
    expect(seriesStyle({ index: 9 }).dash).toBeUndefined();
    const eleventh = seriesStyle({ index: 10 });
    expect(eleventh.slot).toBe(seriesStyle({ index: 0 }).slot);
    expect(eleventh.dash).toBe(SERIES_DASHES[1]);
    // 14 series are all distinguishable (colour + dash is unique).
    const keys = Array.from({ length: 14 }, (_, i) => {
      const s = seriesStyle({ index: i });
      return `${s.slot}/${s.dash}`;
    });
    expect(new Set(keys).size).toBe(14);
  });

  it("never uses a status colour", () => {
    for (let i = 0; i < 30; i += 1) {
      expect(seriesStyle({ index: i }).color).toMatch(/^hsl\(var\(--chart-\d+\)\)$/);
    }
  });

  it("assigns styles by position among ALL series, so hiding one never recolours", () => {
    const styles = assignSeriesStyles({ ids: ["a", "b", "c"] });
    expect(styles.get("b")).toEqual(seriesStyle({ index: 1 }));
    expect(styles.size).toBe(3);
  });
});

describe("palette tokens (shipped css)", () => {
  for (const [name, selector, surface] of [
    ["light", ":root", "card"],
    ["dark", ".dark", "card"],
  ] as const) {
    const vars = readVars({ selector });
    const hex = (slot: number) =>
      hslTripleToHex({ triple: vars.get(`chart-${slot}`) ?? "" });
    const bg = hslTripleToHex({ triple: vars.get(surface) ?? "" });

    it(`${name}: every series hue reaches 3:1 on the card surface`, () => {
      for (const slot of SERIES_TOKEN_ORDER) {
        expect(contrastRatio({ fg: hex(slot), bg })).toBeGreaterThanOrEqual(3);
      }
    });

    it(`${name}: hues are pairwise distinct and neighbours far apart`, () => {
      const slots = [...SERIES_TOKEN_ORDER];
      for (const [i, a] of slots.entries()) {
        for (const b of slots.slice(i + 1)) {
          expect(deltaE(hex(a), hex(b))).toBeGreaterThan(10);
        }
      }
      for (const [i, a] of slots.entries()) {
        const next = slots[i + 1];
        if (next !== undefined) {
          expect(deltaE(hex(a), hex(next))).toBeGreaterThan(30);
        }
      }
    });

    it(`${name}: no hue is a status colour`, () => {
      for (const slot of SERIES_TOKEN_ORDER) {
        for (const status of ["status-up", "status-degraded", "status-down"]) {
          const statusHex = hslTripleToHex({ triple: vars.get(status) ?? "" });
          expect(deltaE(hex(slot), statusHex)).toBeGreaterThan(15);
        }
      }
    });
  }
});
