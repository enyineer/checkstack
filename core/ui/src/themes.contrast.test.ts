import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio, hslTripleToHex } from "./tokens/color";

/**
 * WCAG guard over the SHIPPED css (`themes.css`), not the palette source:
 * every status text token must reach 4.5:1 (1.4.3) on every surface token
 * a word can sit on, in both modes, and `border-strong` must reach 3:1
 * (1.4.11). The base `--status-*` tokens are glyph/fill colours and are
 * covered at 3:1 by `tokens/porcelain.contrast.test.ts`.
 */

const css = readFileSync(join(import.meta.dir, "themes.css"), "utf8");

function readBlock({ selector }: { selector: ":root" | ".dark" }): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`themes.css has no ${selector} block`);
  const end = css.indexOf("\n  }", start);
  return css.slice(start, end);
}

function readVars({ block }: { block: string }): Map<string, string> {
  const vars = new Map<string, string>();
  for (const match of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    vars.set(match[1], match[2].replace(/\/\*.*?\*\//g, "").trim());
  }
  return vars;
}

const MODES = [
  { name: "light", vars: readVars({ block: readBlock({ selector: ":root" }) }) },
  { name: ".dark", vars: readVars({ block: readBlock({ selector: ".dark" }) }) },
] as const;

const SURFACES = ["background", "card", "surface", "surface-inset"] as const;

const STATUS_TEXT_TOKENS = [
  "status-up-text",
  "status-degraded-text",
  "status-down-text",
  "status-maintenance-text",
  "status-nodata-text",
  "status-neutral-text",
  // legacy aliases that components still render words with
  "status-ok",
  "status-warn",
  "status-unknown",
  "status-info",
] as const;

function hexOf({
  vars,
  name,
}: {
  vars: Map<string, string>;
  name: string;
}): string {
  const triple = vars.get(name);
  if (!triple) throw new Error(`token --${name} is not defined`);
  return hslTripleToHex({ triple });
}

describe("themes.css contrast", () => {
  for (const mode of MODES) {
    for (const surface of SURFACES) {
      for (const token of STATUS_TEXT_TOKENS) {
        it(`${mode.name}: ${token} on ${surface} >= 4.5:1`, () => {
          const ratio = contrastRatio({
            fg: hexOf({ vars: mode.vars, name: token }),
            bg: hexOf({ vars: mode.vars, name: surface }),
          });
          expect(ratio).toBeGreaterThanOrEqual(4.5);
        });
      }

      it(`${mode.name}: border-strong on ${surface} >= 3:1`, () => {
        const ratio = contrastRatio({
          fg: hexOf({ vars: mode.vars, name: "border-strong" }),
          bg: hexOf({ vars: mode.vars, name: surface }),
        });
        expect(ratio).toBeGreaterThanOrEqual(3);
      });
    }
  }
});
