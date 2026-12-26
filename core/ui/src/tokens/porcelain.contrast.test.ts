import { describe, expect, it } from "bun:test";
import { porcelainTokens, type PorcelainPalette } from "./porcelain";
import { contrastRatio } from "./color";

/**
 * WCAG contrast guard for the Porcelain tokens (PLAN.md section 3).
 *
 * - Text tokens need 4.5:1 (WCAG 1.4.3) on every background they sit on.
 * - Graphic tokens (status glyph fills, heartbeat ticks, the cobalt focus
 *   ring) and form-control borders need 3:1 (WCAG 1.4.11).
 *
 * `border` / `border-strong` are decorative separators only and are
 * deliberately NOT in the matrix; a control boundary uses `input`.
 */

type Key = Exclude<keyof PorcelainPalette, "chart" | "selectionAlpha" | "shadowFloat">;

const BACKGROUNDS: readonly Key[] = ["surface", "ground", "inset"];

const TEXT_TOKENS: readonly Key[] = [
  "ink",
  "muted",
  "link",
  "upText",
  "degradedText",
  "downText",
  "maintenanceText",
];

const GRAPHIC_TOKENS: readonly Key[] = [
  "input",
  "link",
  "up",
  "degraded",
  "down",
  "maintenance",
];

const THEMES = ["light", "dark"] as const;

describe("porcelain contrast", () => {
  for (const theme of THEMES) {
    const palette = porcelainTokens[theme];

    for (const bg of BACKGROUNDS) {
      for (const fg of TEXT_TOKENS) {
        it(`${theme}: text ${fg} on ${bg} >= 4.5:1`, () => {
          const ratio = contrastRatio({ fg: palette[fg], bg: palette[bg] });
          expect(ratio).toBeGreaterThanOrEqual(4.5);
        });
      }
      for (const fg of GRAPHIC_TOKENS) {
        it(`${theme}: graphic ${fg} on ${bg} >= 3:1`, () => {
          const ratio = contrastRatio({ fg: palette[fg], bg: palette[bg] });
          expect(ratio).toBeGreaterThanOrEqual(3);
        });
      }
    }

    it(`${theme}: text on the filled ink button >= 4.5:1`, () => {
      expect(
        contrastRatio({ fg: palette.inkContrast, bg: palette.ink }),
      ).toBeGreaterThanOrEqual(4.5);
    });

    it(`${theme}: chart series reach 3:1 on surface`, () => {
      for (const series of palette.chart) {
        expect(
          contrastRatio({ fg: series, bg: palette.surface }),
        ).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("matches the published reference ratios (sanity check of the formula)", () => {
    // PLAN.md section 3: up-text 5.87 on light surface, input 3.95 on light surface.
    const light = porcelainTokens.light;
    expect(contrastRatio({ fg: light.upText, bg: light.surface })).toBeCloseTo(
      5.87,
      1,
    );
    expect(contrastRatio({ fg: light.input, bg: light.surface })).toBeCloseTo(
      3.95,
      1,
    );
  });
});
