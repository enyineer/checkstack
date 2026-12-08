import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { porcelainTokens } from "@checkstack/ui";

/**
 * The static favicon (shown before the app boots, and on pages without the
 * live favicon) is a literal SVG file. Keep it flat and in lock-step with the
 * Porcelain ink tokens.
 */
const svg = fs.readFileSync(
  path.join(import.meta.dir, "..", "public", "favicon.svg"),
  "utf8",
);

/**
 * `*.svg` is stored in Git LFS, and the unit-test CI job checks out without
 * LFS, so there the file is a pointer. Only assert on the real file.
 */
const isLfsPointer = svg.startsWith("version https://git-lfs.github.com/spec/");

describe.skipIf(isLfsPointer)("static favicon", () => {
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
