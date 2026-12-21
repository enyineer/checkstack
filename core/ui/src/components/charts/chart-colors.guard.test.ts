import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { toneVar } from "./TimeSeriesChart";

/**
 * Guard: theme variables are bare HSL triples, so a chart colour written as a
 * bare `var(--x)` (SVG `stroke` / `fill` attributes, or colour strings in a
 * `*.tsx` chart) is invalid CSS and silently falls back to none/black (the SLO
 * target line was invisible). Every colour must be `hsl(var(--x))`.
 */
const chartDir = import.meta.dir;

function sourceFiles({ dir }: { dir: string }): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles({ dir: path });
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe("chart colours", () => {
  it("wraps every reference-line tone in hsl()", () => {
    for (const color of Object.values(toneVar)) {
      expect(color).toMatch(/^hsl\(var\(--[a-z-]+\)\)$/);
    }
  });

  it("never paints an SVG stroke or fill with a bare var(--x)", () => {
    const bare = /(?:stroke|fill|color)\s*[=:]\s*[{"'`]+\s*var\(--/;
    const offenders = sourceFiles({ dir: chartDir })
      .filter((file) => bare.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(chartDir.length + 1));
    expect(offenders).toEqual([]);
  });
});
