/**
 * Guard: no dark screenshot taken before the theme settles.
 *
 * The app applies the `light`/`dark` class to `<html>` in an effect, and the
 * table rows animate their colors (`transition-colors`). Emulating a dark
 * color scheme and screenshotting straight after therefore captures a
 * half-applied theme: light-mode text on a dark background. That was the P2c
 * "invisible text in the dark import table" finding, and it was a screenshot
 * artifact, not a CSS bug.
 *
 * The fix is to switch through `setDarkAndSettle` / `setLight`
 * (`core/e2e/tests/support/theme.ts`), which wait for the settled class and the
 * transition. This guard flags any spec that emulates dark and reaches a
 * `screenshot(...)` before a theme-settle signal, so the flake cannot return in
 * a new spec.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

import { hasUnsettledDarkScreenshot } from "./no-unsettled-dark-screenshot.logic";

const ROOT = path.resolve(import.meta.dir, "..");

describe("no unsettled dark screenshot", () => {
  it("finds none in the e2e specs", () => {
    const offenders: string[] = [];
    for (const file of new Glob("core/e2e/tests/**/*.ts").scanSync({ cwd: ROOT })) {
      // The shared helper is the one place allowed to emulate dark directly.
      if (file.startsWith("core/e2e/tests/support/")) continue;
      const source = readFileSync(path.join(ROOT, file), "utf8");
      if (hasUnsettledDarkScreenshot({ source })) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the shared theme helper waiting for the settled class", () => {
    const helper = readFileSync(
      path.join(ROOT, "core/e2e/tests/support/theme.ts"),
      "utf8",
    );
    expect(helper).toMatch(/classList\.contains\(\s*wanted\s*\)/);
    expect(helper).toMatch(/emulateMedia\(\s*\{\s*colorScheme:\s*"dark"/);
    // It waits for the transitions themselves, not for a guessed time.
    expect(helper).toContain("getAnimations()");
    expect(helper).not.toContain("waitForTimeout");
  });

  it("stores no theme on the shared admin", () => {
    // A stored choice wins over the emulated scheme in every later spec, so dark
    // pictures come out light. Only the spec of the switcher itself uses it.
    const offenders = [...new Glob("core/e2e/tests/**/*.ts").scanSync({ cwd: ROOT })].filter(
      (file) =>
        !file.endsWith("/theme.spec.ts") &&
        /name: "Theme"|setTheme\b/.test(readFileSync(path.join(ROOT, file), "utf8")),
    );
    expect(offenders).toEqual([]);
  });

  it("flags a dark emulate that screenshots before the theme settles", () => {
    const offender = `
      await page.emulateMedia({ colorScheme: "dark" });
      await shot({ page, name: "x-dark" });`;
    expect(hasUnsettledDarkScreenshot({ source: offender })).toBe(true);
  });

  it("leaves a dark emulate that waits for the settled class alone", () => {
    const settled = `
      await page.emulateMedia({ colorScheme: "dark" });
      await page.waitForFunction(() => document.documentElement.classList.contains("dark"));
      await shot({ page, name: "x-dark" });`;
    expect(hasUnsettledDarkScreenshot({ source: settled })).toBe(false);
  });

  it("leaves a dark emulate with no screenshot at all alone", () => {
    const noShot = `
      await page.emulateMedia({ colorScheme: "dark" });
      await page.goto("/");`;
    expect(hasUnsettledDarkScreenshot({ source: noShot })).toBe(false);
  });

  it("does not let one test's dark window reach into a later test's shot", () => {
    const acrossTests = `
      test("a", async ({ page }) => {
        await page.emulateMedia({ colorScheme: "dark" });
      });
      test("b", async ({ page }) => {
        await shot({ page, name: "y" });
      });`;
    expect(hasUnsettledDarkScreenshot({ source: acrossTests })).toBe(false);
  });
});
