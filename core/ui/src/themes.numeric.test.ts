import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Guard: `.numeric` is applied to running text (sentences, dates, the wall
 * clock), so it must keep tabular figures but never turn on slashed zeros.
 */
const css = readFileSync(join(import.meta.dir, "themes.css"), "utf8");

describe("themes.css .numeric utility", () => {
  const rule = /\.numeric\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("exists and keeps tabular figures", () => {
    expect(rule).toContain("tabular-nums");
  });

  it("never uses slashed zeros", () => {
    expect(rule).not.toContain("slashed-zero");
    expect(css).not.toMatch(/font-variant-numeric:[^;]*slashed-zero/);
  });
});

describe("monaco touch keyboard glyph", () => {
  it("is hidden (a giant icon over every phone editor)", () => {
    const css = readFileSync(new URL("./themes.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.monaco-editor \.iPadShowKeyboard\s*\{\s*display:\s*none/);
  });
});
