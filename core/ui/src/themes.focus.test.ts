import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: every focusable element shows the same ring, also one without
 * `focusRing`. Without this rule it gets the browser's own outline, which is
 * black or hard to see on the dark theme.
 */
const css = readFileSync(join(import.meta.dir, "themes.css"), "utf8");

describe("themes.css focus ring", () => {
  it("is the default of every element", () => {
    const base = css.slice(css.indexOf("@layer base"), css.indexOf("@layer utilities"));
    const rule = /\n\s*:focus-visible\s*\{([^}]*)\}/.exec(base)?.[1] ?? "";
    expect(rule).toContain("outline: 2px solid hsl(var(--ring))");
    expect(rule).toContain("outline-offset: 2px");
  });
});
