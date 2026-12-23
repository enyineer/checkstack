import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio, hslTripleToHex } from "../../tokens/color";
import {
  colorDistance,
  worstColorBlindDistance,
} from "../../tokens/color-vision";
import {
  assignSeriesStyles,
  FIRST_ROUND_DASHES,
  OTHER_SERIES_STYLE,
  REPEAT_DASHES,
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

describe("seriesStyle", () => {
  it("uses ten distinct token slots before repeating", () => {
    const slots = Array.from({ length: 10 }, (_, i) => seriesStyle({ index: i }).slot);
    expect(new Set(slots).size).toBe(10);
    expect(new Set(slots)).toEqual(new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
  });

  it("starts solid and repeats the hues with dashes the first ten never use", () => {
    expect(seriesStyle({ index: 0 }).dash).toBeUndefined();
    const eleventh = seriesStyle({ index: 10 });
    expect(eleventh.slot).toBe(seriesStyle({ index: 0 }).slot);
    expect(eleventh.dash).toBe(REPEAT_DASHES[0]);
    for (const dash of REPEAT_DASHES) expect(FIRST_ROUND_DASHES).not.toContain(dash);
  });

  it("gives forty series forty different looks", () => {
    const keys = Array.from({ length: 40 }, (_, i) => {
      const s = seriesStyle({ index: i });
      return `${s.color}/${s.dash}`;
    });
    expect(new Set(keys).size).toBe(40);
  });

  it("gives Other its own style and spends no colour on it", () => {
    const styles = assignSeriesStyles({
      ids: ["a", "rest", "b"],
      otherIds: new Set(["rest"]),
    });
    expect(styles.get("rest")).toEqual(OTHER_SERIES_STYLE);
    expect(styles.get("b")).toEqual(seriesStyle({ index: 1 }));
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

    const slots = [...SERIES_TOKEN_ORDER];
    const pairs = slots.flatMap((a, i) =>
      slots.slice(i + 1).map((b, k) => ({ i, j: i + 1 + k, a, b })),
    );

    it(`${name}: neighbours and the first five are far apart, colour blind or not`, () => {
      for (const { i, j, a, b } of pairs) {
        if (j !== i + 1 && j >= 5) continue;
        const pair = { a: hex(a), b: hex(b) };
        expect(colorDistance(pair)).toBeGreaterThanOrEqual(15);
        expect(worstColorBlindDistance(pair)).toBeGreaterThanOrEqual(9.5);
      }
    });

    it(`${name}: any two hues differ; the close ones for the colour blind have another dash`, () => {
      for (const { i, j, a, b } of pairs) {
        const pair = { a: hex(a), b: hex(b) };
        expect(colorDistance(pair)).toBeGreaterThanOrEqual(10);
        expect(worstColorBlindDistance(pair)).toBeGreaterThanOrEqual(6);
        if (worstColorBlindDistance(pair) < 8) {
          expect(FIRST_ROUND_DASHES[i]).not.toBe(FIRST_ROUND_DASHES[j]);
        }
      }
    });

    it(`${name}: Other and the muted text are no series colour`, () => {
      for (const token of ["chart-other", "muted-foreground"]) {
        const grey = hslTripleToHex({ triple: vars.get(token) ?? "" });
        for (const slot of slots) {
          expect(colorDistance({ a: hex(slot), b: grey })).toBeGreaterThanOrEqual(10);
        }
      }
    });

    it(`${name}: no hue is a status colour`, () => {
      for (const slot of SERIES_TOKEN_ORDER) {
        for (const status of ["status-up", "status-degraded", "status-down"]) {
          const statusHex = hslTripleToHex({ triple: vars.get(status) ?? "" });
          expect(colorDistance({ a: hex(slot), b: statusHex })).toBeGreaterThanOrEqual(10);
        }
      }
    });
  }
});
