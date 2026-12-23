import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { porcelainTokens } from "@checkstack/ui/host";

/**
 * The static favicon (shown before the app boots, and on pages without the
 * live favicon) is a literal SVG file. Keep it flat and in lock-step with the
 * Porcelain ink tokens.
 */
const svg = fs.readFileSync(
  path.join(import.meta.dir, "..", "public", "favicon.svg"),
  "utf8",
);

describe("static favicon", () => {
  /**
   * `*.svg` is stored in Git LFS. The unit-test CI job pulls it (a skip on a
   * pointer would hide this suite in exactly the job that should run it).
   */
  it("is checked out from Git LFS, not a pointer (run `git lfs pull`)", () => {
    expect(svg.startsWith("version https://git-lfs.github.com/spec/")).toBe(false);
  });

  it("is the flat ink mark (no gradient, no filter, no violet)", () => {
    expect(svg).not.toContain("Gradient");
    expect(svg).not.toContain("<filter");
    expect(svg.toLowerCase()).not.toContain("#7c3aed");
  });

  it("uses the porcelain ink colours for both themes", () => {
    expect(svg).toContain(`fill: ${porcelainTokens.light.ink};`);
    expect(svg).toContain(`stroke: ${porcelainTokens.light.inkContrast};`);
    expect(svg).toContain(`fill: ${porcelainTokens.dark.ink};`);
    expect(svg).toContain(`stroke: ${porcelainTokens.dark.inkContrast};`);
  });
});
